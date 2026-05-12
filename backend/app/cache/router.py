"""
缓存设计演示：可视化展示缓存击穿、穿透、雪崩及应对方案。

接口：
- GET  /api/cache/product/{id}           带缓存的商品查询（演示缓存穿透/击穿）
- POST /api/cache/scenario/{name}        触发指定故障场景
- GET  /api/cache/stats                  缓存命中率统计
- POST /api/cache/reset                  重置演示数据
"""
from __future__ import annotations

import asyncio
import json
import random
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/cache", tags=["cache"])

# 统计 key
STATS_KEY = "cache:stats"
# 分布式锁（防止缓存击穿用）
LOCK_PREFIX = "cache:lock:product:"
# 空值占位（防止缓存穿透）
NULL_PLACEHOLDER = "__NULL__"

# 模拟数据库（演示用）
_FAKE_DB: dict[int, dict] = {
    i: {"id": i, "name": f"商品{i}", "price": random.randint(100, 9999), "stock": random.randint(0, 100)}
    for i in range(1, 21)
}


async def _incr_stat(key: str) -> None:
    redis = get_redis()
    await redis.hincrby(STATS_KEY, key, 1)


async def _query_db(product_id: int) -> dict | None:
    """模拟数据库查询，耗时 50-100ms。"""
    await asyncio.sleep(random.uniform(0.05, 0.1))
    return _FAKE_DB.get(product_id)


# ─── 互斥锁防击穿（singleflight 模式）────────────────
async def get_product_with_mutex(product_id: int) -> dict | None:
    """
    缓存击穿防御：互斥锁（只让一个请求查 DB，其余等待）。
    适合热点 key 过期瞬间的并发重建场景。
    """
    redis = get_redis()
    cache_key = f"cache:product:{product_id}"

    # 1. 先查缓存
    cached = await redis.get(cache_key)
    if cached is not None:
        await _incr_stat("hit")
        if cached == NULL_PLACEHOLDER:
            return None  # 空值占位，说明 DB 里也没有
        return json.loads(cached)

    await _incr_stat("miss")

    # 2. 缓存 miss → 抢分布式锁
    lock_key = LOCK_PREFIX + str(product_id)
    acquired = await redis.set(lock_key, "1", nx=True, ex=3)  # nx=True 是原子操作

    if acquired:
        # 抢到锁：查 DB，回填缓存
        try:
            data = await _query_db(product_id)
            if data is None:
                # 缓存空值，防止缓存穿透（TTL 短一点）
                await redis.setex(cache_key, 30, NULL_PLACEHOLDER)
            else:
                # 加随机 jitter 防止大批 key 同时过期（雪崩）
                ttl = 60 + random.randint(-10, 10)
                await redis.setex(cache_key, ttl, json.dumps(data))
            return data
        finally:
            await redis.delete(lock_key)
    else:
        # 没抢到锁：等一下重试（简单轮询，生产可用 pub/sub 唤醒）
        for _ in range(5):
            await asyncio.sleep(0.05)
            cached = await redis.get(cache_key)
            if cached is not None:
                await _incr_stat("hit")
                return None if cached == NULL_PLACEHOLDER else json.loads(cached)
        # 超时兜底：直接查 DB（降级）
        await _incr_stat("fallback")
        return await _query_db(product_id)


@router.get("/product/{product_id}")
async def get_product(
    product_id: int = Path(ge=1, le=100),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    t0 = time.time()
    result = await get_product_with_mutex(product_id)
    elapsed_ms = round((time.time() - t0) * 1000, 1)

    if result is None:
        raise HTTPException(404, f"商品 {product_id} 不存在（空值已缓存 30s，防穿透）")

    return {**result, "_elapsed_ms": elapsed_ms}


@router.post("/scenario/{scenario}")
async def trigger_scenario(
    scenario: str,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """
    触发演示场景：
    - penetration  缓存穿透（查不存在的 key，大量打 DB）
    - breakdown    缓存击穿（热点 key 过期，模拟并发重建）
    - avalanche    缓存雪崩（大批 key 同时过期）
    """
    redis = get_redis()

    if scenario == "penetration":
        # 查一批不存在的 ID（如果没有空值缓存，每次都打 DB）
        results = []
        for fake_id in range(900, 910):
            data = await get_product_with_mutex(fake_id)
            results.append({"id": fake_id, "found": data is not None})
        return {"scenario": "penetration", "desc": "查询不存在商品，空值已缓存防穿透", "results": results}

    elif scenario == "breakdown":
        # 删掉热点 key，模拟过期，然后并发查询
        await redis.delete("cache:product:1")
        tasks = [get_product_with_mutex(1) for _ in range(10)]
        await asyncio.gather(*tasks)
        stats = await redis.hgetall(STATS_KEY)
        return {"scenario": "breakdown", "desc": "互斥锁保证只有一个请求打 DB", "stats": stats}

    elif scenario == "avalanche":
        # 清空大批 key，模拟同时过期
        keys = [f"cache:product:{i}" for i in range(1, 21)]
        await redis.delete(*keys)
        return {"scenario": "avalanche", "desc": "大批 key 已清空，随机 TTL 抖动防止雪崩", "cleared": len(keys)}

    raise HTTPException(400, f"未知场景: {scenario}，支持: penetration / breakdown / avalanche")


@router.get("/stats")
async def get_stats(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    stats = await redis.hgetall(STATS_KEY)
    hit = int(stats.get("hit", 0))
    miss = int(stats.get("miss", 0))
    fallback = int(stats.get("fallback", 0))
    total = hit + miss
    hit_rate = round(hit / total * 100, 1) if total > 0 else 0
    return {
        "hit": hit, "miss": miss, "fallback": fallback,
        "total": total, "hit_rate": f"{hit_rate}%",
    }


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    keys_to_del = [f"cache:product:{i}" for i in range(1, 101)]
    keys_to_del.append(STATS_KEY)
    await redis.delete(*keys_to_del)
    return {"message": "缓存和统计已重置"}
