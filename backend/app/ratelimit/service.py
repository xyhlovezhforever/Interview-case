"""
分布式限流服务。

实现三种算法，可在接口级别切换：
1. 固定窗口 (Fixed Window)   — 最简单，有边界突刺问题
2. 滑动窗口 (Sliding Window) — 用 Redis Sorted Set，精确但内存稍多
3. 令牌桶  (Token Bucket)    — 允许短暂突刺到 burst，更贴近真实业务

讲解要点：三种算法的取舍在 doc.md 里有完整对比。
"""
from __future__ import annotations

import time
from dataclasses import dataclass
from enum import Enum

from app.core.fake_redis import get_redis


class Algorithm(str, Enum):
    FIXED_WINDOW = "fixed_window"
    SLIDING_WINDOW = "sliding_window"
    TOKEN_BUCKET = "token_bucket"


@dataclass
class RateResult:
    allowed: bool
    remaining: int       # 剩余请求数 / 令牌数
    reset_in: float      # 窗口重置或令牌恢复还需秒数
    limit: int
    algorithm: str


# ────────────────────────────────────────────────
# 1. 固定窗口
# ────────────────────────────────────────────────
FIXED_WINDOW_LUA = """
local key    = KEYS[1]
local limit  = tonumber(ARGV[1])
local window = tonumber(ARGV[2])

local current = redis.call('INCR', key)
if current == 1 then
    redis.call('EXPIRE', key, window)
end

local ttl = redis.call('TTL', key)
if current > limit then
    return {0, 0, ttl}
end
return {1, limit - current, ttl}
"""

async def check_fixed_window(key: str, limit: int, window_seconds: int) -> RateResult:
    """
    固定窗口: 每 window_seconds 秒重置计数。
    缺点: 窗口边界可能 2×limit 请求通过（前窗口末尾+后窗口开头）。
    """
    redis = get_redis()
    # fakeredis 不支持 eval，用原生命令模拟
    full_key = f"rl:fw:{key}"
    current = await redis.incr(full_key)
    if current == 1:
        await redis.expire(full_key, window_seconds)
    ttl = await redis.ttl(full_key)
    allowed = current <= limit
    return RateResult(
        allowed=allowed,
        remaining=max(0, limit - current),
        reset_in=float(ttl if ttl > 0 else window_seconds),
        limit=limit,
        algorithm=Algorithm.FIXED_WINDOW,
    )


# ────────────────────────────────────────────────
# 2. 滑动窗口 (Sorted Set)
# ────────────────────────────────────────────────
async def check_sliding_window(key: str, limit: int, window_seconds: int) -> RateResult:
    """
    滑动窗口: 用 Sorted Set，score = timestamp(ms)。
    每次请求:
      1. ZREMRANGEBYSCORE 删除窗口外的旧记录
      2. ZCARD 算当前窗口内请求数
      3. 未超限则 ZADD 写入当前时间戳
    精确、无边界突刺，但每个请求多几次 Redis 命令。
    """
    redis = get_redis()
    now_ms = int(time.time() * 1000)
    window_ms = window_seconds * 1000
    full_key = f"rl:sw:{key}"

    # pipeline 减少 RTT
    pipe = redis.pipeline()
    pipe.zremrangebyscore(full_key, 0, now_ms - window_ms)
    pipe.zcard(full_key)
    pipe.expire(full_key, window_seconds + 1)
    results = await pipe.execute()
    count = results[1]

    allowed = count < limit
    if allowed:
        await redis.zadd(full_key, {str(now_ms): now_ms})

    return RateResult(
        allowed=allowed,
        remaining=max(0, limit - count - (1 if allowed else 0)),
        reset_in=float(window_seconds),
        limit=limit,
        algorithm=Algorithm.SLIDING_WINDOW,
    )


# ────────────────────────────────────────────────
# 3. 令牌桶 (Token Bucket)
# ────────────────────────────────────────────────
async def check_token_bucket(
    key: str,
    capacity: int,      # 桶容量（burst 上限）
    refill_rate: float, # 每秒补充令牌数
    consume: int = 1,
) -> RateResult:
    """
    令牌桶:
    - 桶以 refill_rate 速率持续补充，最多 capacity 个
    - 每次请求消耗 consume 个令牌
    - 允许短暂突刺（桶满时可瞬间处理 capacity 个请求）
    - 适合：API 限速、允许合理突刺的场景
    """
    redis = get_redis()
    full_key = f"rl:tb:{key}"
    now = time.time()

    raw = await redis.hmget(full_key, "tokens", "last_refill")
    tokens_str, last_refill_str = raw[0], raw[1]

    if tokens_str is None:
        # 首次：桶满
        tokens = float(capacity)
        last_refill = now
    else:
        tokens = float(tokens_str)
        last_refill = float(last_refill_str)
        # 按时间差补充令牌
        elapsed = now - last_refill
        tokens = min(capacity, tokens + elapsed * refill_rate)
        last_refill = now

    allowed = tokens >= consume
    if allowed:
        tokens -= consume

    pipe = redis.pipeline()
    pipe.hset(full_key, mapping={"tokens": tokens, "last_refill": last_refill})
    pipe.expire(full_key, int(capacity / refill_rate) + 10)
    await pipe.execute()

    # 距离下一个令牌恢复的秒数
    reset_in = (consume - tokens) / refill_rate if not allowed else 0.0

    return RateResult(
        allowed=allowed,
        remaining=int(tokens),
        reset_in=round(reset_in, 2),
        limit=capacity,
        algorithm=Algorithm.TOKEN_BUCKET,
    )
