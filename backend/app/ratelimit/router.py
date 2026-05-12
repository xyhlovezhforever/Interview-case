"""
限流演示路由。

- GET  /api/ratelimit/probe        用指定算法对当前用户测试限流
- GET  /api/ratelimit/status       查看三种算法当前状态
- POST /api/ratelimit/reset        重置限流计数（演示用）
"""
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse

from app.core.deps import CurrentUser, get_current_user
from app.ratelimit.service import (
    Algorithm,
    check_fixed_window,
    check_sliding_window,
    check_token_bucket,
)

router = APIRouter(prefix="/api/ratelimit", tags=["ratelimit"])

# 演示用限流配置（偏小，方便触发）
DEMO_LIMIT = 5          # 每窗口/桶容量 5 次
DEMO_WINDOW = 10        # 窗口 10 秒
DEMO_REFILL = 0.5       # 令牌桶每秒补充 0.5 个


@router.get("/probe")
async def probe(
    algorithm: Algorithm = Query(Algorithm.SLIDING_WINDOW),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """用指定算法检查当前用户是否被限流。"""
    key = f"user:{current.id}"

    if algorithm == Algorithm.FIXED_WINDOW:
        result = await check_fixed_window(key, DEMO_LIMIT, DEMO_WINDOW)
    elif algorithm == Algorithm.SLIDING_WINDOW:
        result = await check_sliding_window(key, DEMO_LIMIT, DEMO_WINDOW)
    else:
        result = await check_token_bucket(key, DEMO_LIMIT, DEMO_REFILL)

    if not result.allowed:
        # 标准做法: 429 + Retry-After header
        return JSONResponse(
            status_code=429,
            content={
                "detail": "请求过于频繁，请稍后再试",
                "algorithm": result.algorithm,
                "remaining": result.remaining,
                "reset_in": result.reset_in,
                "limit": result.limit,
            },
            headers={"Retry-After": str(int(result.reset_in) + 1)},
        )

    return {
        "allowed": True,
        "algorithm": result.algorithm,
        "remaining": result.remaining,
        "reset_in": result.reset_in,
        "limit": result.limit,
        "message": f"请求通过，还剩 {result.remaining} 次",
    }


@router.get("/status")
async def status(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """同时查三种算法的当前状态（不消耗配额）。"""
    from app.core.fake_redis import get_redis
    import time

    redis = get_redis()
    uid = current.id
    now_ms = int(time.time() * 1000)
    window_ms = DEMO_WINDOW * 1000

    # 固定窗口
    fw_count = int(await redis.get(f"rl:fw:user:{uid}") or 0)
    fw_ttl = int(await redis.ttl(f"rl:fw:user:{uid}") or DEMO_WINDOW)

    # 滑动窗口
    await redis.zremrangebyscore(f"rl:sw:user:{uid}", 0, now_ms - window_ms)
    sw_count = int(await redis.zcard(f"rl:sw:user:{uid}") or 0)

    # 令牌桶
    tb_raw = await redis.hmget(f"rl:tb:user:{uid}", "tokens", "last_refill")
    if tb_raw[0] is None:
        tb_tokens = DEMO_LIMIT
    else:
        import time as t
        elapsed = t.time() - float(tb_raw[1])
        tb_tokens = min(DEMO_LIMIT, float(tb_raw[0]) + elapsed * DEMO_REFILL)

    return {
        "config": {"limit": DEMO_LIMIT, "window": DEMO_WINDOW, "refill_rate": DEMO_REFILL},
        "fixed_window":   {"count": fw_count,  "remaining": max(0, DEMO_LIMIT - fw_count),  "reset_in": fw_ttl},
        "sliding_window": {"count": sw_count,  "remaining": max(0, DEMO_LIMIT - sw_count),  "reset_in": DEMO_WINDOW},
        "token_bucket":   {"tokens": round(tb_tokens, 2), "remaining": int(tb_tokens), "capacity": DEMO_LIMIT},
    }


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """演示用：重置当前用户所有限流计数。"""
    from app.core.fake_redis import get_redis
    redis = get_redis()
    uid = current.id
    await redis.delete(
        f"rl:fw:user:{uid}",
        f"rl:sw:user:{uid}",
        f"rl:tb:user:{uid}",
    )
    return {"message": "已重置"}
