"""
实时 UV/PV 统计演示（HyperLogLog + 滑动窗口）。

常见面试题：如何统计日活（DAU）？如何统计某页面过去 1 小时 UV？

接口：
- POST /api/uvcount/track            记录一次 PV/UV（用 HyperLogLog 去重）
- GET  /api/uvcount/stats            当前统计数据
- GET  /api/uvcount/realtime/stream  SSE 实时推送统计（每 2 秒更新）
- POST /api/uvcount/reset            重置演示数据

技术点：
- HyperLogLog：PFADD 去重统计 UV，误差约 0.81%，只用 12KB 内存
- Sorted Set：滑动窗口 PV（score=timestamp），实时统计任意窗口
- Redis INCR：精确 PV 计数
- 模拟多用户访问，自动随机生成 user_id + page
"""
from __future__ import annotations

import asyncio
import json
import random
import time
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/uvcount", tags=["uvcount"])

PAGES = ["/home", "/product", "/cart", "/checkout", "/about", "/blog", "/search"]
HLL_KEY = "uv:hll:today"           # HyperLogLog 全天 UV
PV_KEY = "uv:pv:total"             # 精确 PV 总数
SLIDE_KEY = "uv:pv:slide"          # Sorted Set 滑动窗口（score=ms）
PAGE_PV_PREFIX = "uv:page:"        # 各页面 PV：HASH


async def _do_track(user_id: str, page: str, redis=None) -> dict:
    if redis is None:
        redis = get_redis()
    now_ms = int(time.time() * 1000)

    pipe = redis.pipeline()
    pipe.pfadd(HLL_KEY, user_id)               # HLL UV 去重
    pipe.incr(PV_KEY)                           # 精确 PV +1
    pipe.zadd(SLIDE_KEY, {f"{now_ms}:{random.random()}": now_ms})  # 滑动窗口
    pipe.hincrby("uv:page:pvs", page, 1)        # 各页面 PV
    await pipe.execute()

    return {"user_id": user_id, "page": page, "ts": now_ms}


@router.post("/track")
async def track(
    current: Annotated[CurrentUser, Depends(get_current_user)],
    page: str = Query("/home"),
) -> dict:
    """记录当前用户访问指定页面。"""
    uid = f"u{current.id}"
    result = await _do_track(uid, page)
    return {**result, "message": "已记录"}


@router.get("/stats")
async def get_stats(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    now_ms = int(time.time() * 1000)
    window_1h = 3600 * 1000
    window_5m = 300 * 1000

    # 清理 1 小时前的滑动窗口数据
    await redis.zremrangebyscore(SLIDE_KEY, 0, now_ms - window_1h)

    pipe = redis.pipeline()
    pipe.pfcount(HLL_KEY)                                          # 今日 UV（HLL 估算）
    pipe.get(PV_KEY)                                               # 总 PV
    pipe.zcount(SLIDE_KEY, now_ms - window_1h, now_ms)            # 近 1h PV
    pipe.zcount(SLIDE_KEY, now_ms - window_5m, now_ms)            # 近 5min PV
    pipe.hgetall("uv:page:pvs")                                    # 各页面 PV
    results = await pipe.execute()

    uv = int(results[0] or 0)
    pv = int(results[1] or 0)
    pv_1h = int(results[2] or 0)
    pv_5m = int(results[3] or 0)
    page_pvs = {k: int(v) for k, v in (results[4] or {}).items()}

    return {
        "uv_today": uv,
        "pv_total": pv,
        "pv_1h": pv_1h,
        "pv_5m": pv_5m,
        "page_pvs": page_pvs,
        "uv_note": "HyperLogLog 估算，误差 ≈ 0.81%",
    }


@router.get("/realtime/stream")
async def realtime_stream(
    token: str = Query(...),
) -> StreamingResponse:
    """SSE 实时推送统计数据，同时每秒模拟 2~5 次随机用户访问。"""
    from app.core.config import settings
    from jose import jwt as jose_jwt
    try:
        jose_jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except Exception:
        async def _err():
            yield 'event: error\ndata: {"detail":"invalid token"}\n\n'
        return StreamingResponse(_err(), media_type="text/event-stream")

    async def _gen():
        redis = get_redis()
        tick = 0
        while True:
            # 模拟随机用户访问
            n = random.randint(2, 5)
            for _ in range(n):
                uid = f"u{random.randint(1, 50)}"
                page = random.choice(PAGES)
                await _do_track(uid, page, redis)

            # 获取统计并推送
            stats = await get_stats()
            stats["tick"] = tick
            yield f"data: {json.dumps(stats)}\n\n"
            tick += 1
            await asyncio.sleep(2)

    return StreamingResponse(_gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    await redis.delete(HLL_KEY, PV_KEY, SLIDE_KEY, "uv:page:pvs")
    return {"message": "已重置"}
