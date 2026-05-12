"""
秒杀服务。

核心思想:
- 库存放 Redis(内存),不打 DB,避免 DB 锁竞争
- 抢购走 Lua 脚本,在 Redis 端原子完成 [检查库存 + 扣减 + 用户去重]
- 成功扣减后写入 Redis Stream,后台消费者异步落 DB 订单(削峰)
- 失败路径区分:活动未开始 / 已结束 / 售罄 / 重复下单
"""
from __future__ import annotations

import asyncio
import json
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import SessionLocal
from app.core.fake_redis import get_redis
from app.seckill.models import Product, SeckillOrder

logger = logging.getLogger(__name__)

STOCK_KEY = "seckill:stock:{pid}"
USER_SET_KEY = "seckill:joined:{pid}"
ACTIVITY_KEY = "seckill:activity:{pid}"  # JSON: start_at/end_at
STREAM_KEY = "seckill:orders"
CONSUMER_GROUP = "order_writers"


class SeckillResult(str, Enum):
    OK = "ok"
    SOLD_OUT = "sold_out"
    DUPLICATED = "duplicated"
    NOT_STARTED = "not_started"
    ENDED = "ended"
    NOT_FOUND = "not_found"


@dataclass
class SeckillResponse:
    result: SeckillResult
    order_no: Optional[str] = None
    remaining: Optional[int] = None
    message: str = ""


# ───────────────────────────────────────────────────────────────────
# 生产实践: 用 Lua 脚本在 Redis 端原子完成
# 「时间窗 + 库存 + 去重 + 扣减」,讲解 Tab 展示。
# ───────────────────────────────────────────────────────────────────
SECKILL_LUA = """
local stock_key = KEYS[1]
local user_set  = KEYS[2]
local act_key   = KEYS[3]
local user_id   = ARGV[1]
local now_ts    = tonumber(ARGV[2])

local act = redis.call('GET', act_key)
if not act then return {'not_found'} end

local start_ts = tonumber(string.match(act, '"start_ts":(%d+)'))
local end_ts   = tonumber(string.match(act, '"end_ts":(%d+)'))
if start_ts and now_ts < start_ts then return {'not_started'} end
if end_ts and now_ts >= end_ts then return {'ended'} end

if redis.call('SISMEMBER', user_set, user_id) == 1 then
    return {'duplicated'}
end

local stock = tonumber(redis.call('GET', stock_key) or '0')
if stock <= 0 then return {'sold_out'} end

redis.call('DECR', stock_key)
redis.call('SADD', user_set, user_id)
return {'ok', stock - 1}
"""

# Demo 实现: 在 fakeredis 没装 lupa 的情况下,用 WATCH + MULTI/EXEC 乐观锁
# 提供和 Lua 等价的原子语义。讲解里说明两种方案的取舍。
async def _seckill_optimistic(redis, product_id: int, user_id: int, now_ts: int) -> list:
    stock_key = STOCK_KEY.format(pid=product_id)
    user_set = USER_SET_KEY.format(pid=product_id)
    act_key = ACTIVITY_KEY.format(pid=product_id)

    for _attempt in range(5):  # WATCH 冲突重试
        async with redis.pipeline(transaction=True) as pipe:
            try:
                await pipe.watch(stock_key, user_set, act_key)

                act = await pipe.get(act_key)
                if act is None:
                    await pipe.unwatch()
                    return ["not_found"]
                act_data = json.loads(act)
                if now_ts < act_data["start_ts"]:
                    await pipe.unwatch()
                    return ["not_started"]
                if now_ts >= act_data["end_ts"]:
                    await pipe.unwatch()
                    return ["ended"]

                if await pipe.sismember(user_set, str(user_id)):
                    await pipe.unwatch()
                    return ["duplicated"]

                stock = await pipe.get(stock_key)
                stock = int(stock) if stock is not None else 0
                if stock <= 0:
                    await pipe.unwatch()
                    return ["sold_out"]

                pipe.multi()
                pipe.decr(stock_key)
                pipe.sadd(user_set, str(user_id))
                await pipe.execute()
                return ["ok", stock - 1]
            except Exception as e:
                # WatchError 等: 重试
                if "WatchError" in type(e).__name__ or "Watch" in str(e):
                    continue
                raise
    return ["sold_out"]  # 极端情况兜底


async def warmup_product(
    session: AsyncSession,
    name: str,
    price_cents: int,
    stock: int,
    start_at: datetime,
    end_at: datetime,
) -> Product:
    """管理员预热: 写 DB + 写 Redis 库存 + 活动元信息。"""
    product = Product(
        name=name, price_cents=price_cents, total_stock=stock, start_at=start_at, end_at=end_at
    )
    session.add(product)
    await session.commit()
    await session.refresh(product)

    redis = get_redis()
    await redis.set(STOCK_KEY.format(pid=product.id), stock)
    await redis.delete(USER_SET_KEY.format(pid=product.id))
    await redis.set(
        ACTIVITY_KEY.format(pid=product.id),
        json.dumps({"start_ts": int(start_at.timestamp()), "end_ts": int(end_at.timestamp())}),
    )
    return product


async def list_products(session: AsyncSession) -> list[dict]:
    result = await session.execute(select(Product).order_by(Product.id.desc()))
    products = result.scalars().all()
    redis = get_redis()
    out = []
    for p in products:
        remaining = await redis.get(STOCK_KEY.format(pid=p.id))
        out.append(
            {
                "id": p.id,
                "name": p.name,
                "price_cents": p.price_cents,
                "total_stock": p.total_stock,
                "remaining": int(remaining) if remaining is not None else 0,
                "start_at": p.start_at.isoformat(),
                "end_at": p.end_at.isoformat(),
            }
        )
    return out


async def try_seckill(product_id: int, user_id: int) -> SeckillResponse:
    redis = get_redis()
    now_ts = int(datetime.utcnow().timestamp())
    raw = await _seckill_optimistic(redis, product_id, user_id, now_ts)
    code = raw[0] if isinstance(raw, list) else raw
    if code == "ok":
        order_no = uuid.uuid4().hex
        # 写入 Redis Stream(讲解里的生产做法:由后台 consumer 落 DB,削峰)
        await redis.xadd(
            STREAM_KEY,
            {"order_no": order_no, "user_id": str(user_id), "product_id": str(product_id)},
        )
        # 同步落 DB(Demo 简化:fakeredis + 后台 consumer 在某些平台上和 web loop 抢资源,
        # 演示中直接同步写更可靠;生产里删掉这段即可)
        async with SessionLocal() as session:
            order = SeckillOrder(
                order_no=order_no, user_id=user_id, product_id=product_id, status="created",
            )
            session.add(order)
            await session.commit()
        return SeckillResponse(
            result=SeckillResult.OK,
            order_no=order_no,
            remaining=int(raw[1]),
            message="抢购成功",
        )
    return SeckillResponse(result=SeckillResult(code), message={
        "sold_out": "已售罄",
        "duplicated": "您已抢过,每人限购 1 件",
        "not_started": "活动未开始",
        "ended": "活动已结束",
        "not_found": "活动不存在",
    }[code])


async def list_user_orders(session: AsyncSession, user_id: int) -> list[dict]:
    result = await session.execute(
        select(SeckillOrder).where(SeckillOrder.user_id == user_id).order_by(SeckillOrder.id.desc())
    )
    orders = result.scalars().all()
    return [
        {
            "id": o.id,
            "order_no": o.order_no,
            "product_id": o.product_id,
            "status": o.status,
            "created_at": o.created_at.isoformat(),
        }
        for o in orders
    ]


# ─────────────────────────────────────────────────────────────────────
# Stream Consumer: 后台 task,从 Redis Stream 取订单写 DB
# ─────────────────────────────────────────────────────────────────────


async def _ensure_group() -> None:
    redis = get_redis()
    try:
        await redis.xgroup_create(STREAM_KEY, CONSUMER_GROUP, id="0", mkstream=True)
    except Exception as e:
        if "BUSYGROUP" in str(e):
            return
        logger.warning("xgroup_create error: %s", e)


async def order_consumer_loop(stop_event: asyncio.Event) -> None:
    """后台 worker: 从 stream 读消息,写订单到 DB。"""
    await _ensure_group()
    redis = get_redis()
    consumer_name = f"worker-{uuid.uuid4().hex[:8]}"
    logger.info("order consumer started: %s", consumer_name)

    while not stop_event.is_set():
        try:
            entries = await redis.xreadgroup(
                groupname=CONSUMER_GROUP,
                consumername=consumer_name,
                streams={STREAM_KEY: ">"},
                count=20,
                block=500,  # ms
            )
        except Exception as e:
            logger.warning("xreadgroup error: %s", e)
            await asyncio.sleep(0.5)
            continue

        if not entries:
            continue

        for _stream, msgs in entries:
            for msg_id, fields in msgs:
                try:
                    async with SessionLocal() as session:
                        order = SeckillOrder(
                            order_no=fields["order_no"],
                            user_id=int(fields["user_id"]),
                            product_id=int(fields["product_id"]),
                            status="created",
                        )
                        session.add(order)
                        await session.commit()
                    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msg_id)
                except Exception as e:
                    # 失败不 ack, 下次会重投
                    logger.exception("write order failed: %s, msg=%s", e, fields)
                    await asyncio.sleep(0.1)
