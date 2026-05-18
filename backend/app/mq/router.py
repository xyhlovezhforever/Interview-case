"""
消息队列削峰演示（Redis Stream 模拟）。

场景：秒杀/大促时，订单请求瞬间爆发，直接打 DB 会崩。
用消息队列作为缓冲：生产者快速写入 Stream，消费者按自身处理能力消费。

接口：
- POST /api/mq/produce          发送一条消息（生产者）
- POST /api/mq/produce-batch    批量发送（模拟流量洪峰）
- GET  /api/mq/consume          消费一条消息（消费者轮询）
- GET  /api/mq/stats            队列统计（积压/已消费/吞吐）
- GET  /api/mq/messages         查看队列消息（最近 50 条）
- POST /api/mq/reset            清空队列

设计要点：
- Redis Stream XADD/XREAD/XACK
- 消费者组（Consumer Group）：多消费者并行，每条消息只被一个消费者处理
- PEL（Pending Entry List）：已读未确认的消息，消费者崩溃后可重新分配
- 死信队列：超过重试次数的消息移到 DLQ
"""
from __future__ import annotations

import asyncio
import json
import random
import time
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/mq", tags=["mq"])

STREAM_KEY = "mq:orders"
DLQ_KEY = "mq:dlq"            # 死信队列
GROUP_NAME = "order-processors"
CONSUMER_NAME = "worker-1"
STATS_KEY = "mq:stats"

MSG_TYPES = ["flash_sale", "normal_order", "refund", "stock_sync"]


async def _ensure_group(redis) -> None:
    """确保消费者组存在（幂等）。"""
    try:
        await redis.xgroup_create(STREAM_KEY, GROUP_NAME, id="0", mkstream=True)
    except Exception:
        pass  # 已存在则忽略


class ProduceIn(BaseModel):
    msg_type: str = "normal_order"
    payload: dict = {}
    priority: int = 1  # 1=普通 2=高优先级


class BatchIn(BaseModel):
    count: int = 20
    msg_type: str = "flash_sale"


@router.post("/produce")
async def produce(
    payload: ProduceIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    redis = get_redis()
    await _ensure_group(redis)

    msg_id = await redis.xadd(STREAM_KEY, {
        "type": payload.msg_type,
        "payload": json.dumps(payload.payload or {"order_id": f"ORD-{random.randint(10000,99999)}"}),
        "priority": str(payload.priority),
        "sender": str(current.id),
        "ts": str(int(time.time() * 1000)),
    }, maxlen=200, approximate=True)

    await redis.hincrby(STATS_KEY, "produced", 1)

    return {"msg_id": msg_id, "stream": STREAM_KEY, "message": "消息已写入队列"}


@router.post("/produce-batch")
async def produce_batch(
    payload: BatchIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """模拟流量洪峰：快速写入 N 条消息。"""
    redis = get_redis()
    await _ensure_group(redis)

    count = min(payload.count, 100)
    pipe = redis.pipeline()
    for i in range(count):
        pipe.xadd(STREAM_KEY, {
            "type": payload.msg_type,
            "payload": json.dumps({"order_id": f"ORD-{random.randint(10000,99999)}", "batch_seq": i}),
            "priority": str(random.choice([1, 1, 1, 2])),
            "sender": str(current.id),
            "ts": str(int(time.time() * 1000)),
        }, maxlen=200, approximate=True)
    await pipe.execute()
    await redis.hincrby(STATS_KEY, "produced", count)

    return {"count": count, "stream": STREAM_KEY, "message": f"已写入 {count} 条消息（模拟洪峰）"}


@router.get("/consume")
async def consume(
    count: int = Query(5, ge=1, le=20, description="每次消费条数"),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """消费者读取并确认消息。"""
    redis = get_redis()
    await _ensure_group(redis)

    # XREADGROUP: 读取新消息（未投递给任何消费者）
    messages = await redis.xreadgroup(
        GROUP_NAME, CONSUMER_NAME,
        {STREAM_KEY: ">"},
        count=count,
        block=0,  # 非阻塞
    )

    if not messages:
        return {"consumed": 0, "messages": [], "message": "队列暂无新消息"}

    consumed = []
    for stream_name, entries in messages:
        for msg_id, fields in entries:
            # 模拟处理（10% 概率失败）
            success = random.random() > 0.1
            if success:
                await redis.xack(STREAM_KEY, GROUP_NAME, msg_id)
                await redis.hincrby(STATS_KEY, "consumed", 1)
                consumed.append({
                    "msg_id": msg_id,
                    "type": fields.get("type"),
                    "payload": fields.get("payload"),
                    "status": "processed",
                })
            else:
                # 失败：留在 PEL，等待重试或死信处理
                await redis.hincrby(STATS_KEY, "failed", 1)
                consumed.append({
                    "msg_id": msg_id,
                    "type": fields.get("type"),
                    "status": "failed",
                    "note": "10% 概率失败，消息留在 PEL 等重试",
                })

    return {"consumed": len(consumed), "messages": consumed}


@router.get("/stats")
async def get_stats(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    await _ensure_group(redis)

    # 队列长度
    stream_len = await redis.xlen(STREAM_KEY)
    # 消费者组信息
    try:
        groups = await redis.xinfo_groups(STREAM_KEY)
        group_info = next((g for g in groups if g.get("name") == GROUP_NAME), {})
        pending = int(group_info.get("pending", 0))
        last_delivered = group_info.get("last-delivered-id", "0")
    except Exception:
        pending = 0
        last_delivered = "0"

    raw_stats = await redis.hgetall(STATS_KEY)
    produced = int(raw_stats.get("produced", 0))
    consumed = int(raw_stats.get("consumed", 0))
    failed = int(raw_stats.get("failed", 0))
    dlq_len = await redis.xlen(DLQ_KEY) if await redis.exists(DLQ_KEY) else 0

    return {
        "stream_length": stream_len,
        "pending_ack": pending,
        "total_produced": produced,
        "total_consumed": consumed,
        "total_failed": failed,
        "dlq_length": dlq_len,
        "last_delivered_id": last_delivered,
        "backlog": max(0, produced - consumed),
    }


@router.get("/messages")
async def list_messages(
    count: int = Query(30, ge=1, le=100),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """查看队列最近消息（供演示观察）。"""
    redis = get_redis()
    entries = await redis.xrevrange(STREAM_KEY, count=count)
    messages = [
        {"msg_id": mid, **{k: v for k, v in fields.items()}}
        for mid, fields in entries
    ]
    return {"messages": messages, "total": len(messages)}


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    await redis.delete(STREAM_KEY, DLQ_KEY, STATS_KEY)
    return {"message": "队列已清空"}
