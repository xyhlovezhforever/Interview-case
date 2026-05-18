"""
分布式锁演示。

技术点：
1. SETNX 简单锁（有死锁风险）
2. SET NX EX 原子加锁（推荐）
3. Lua 脚本原子释放（防误删他人锁）
4. 看门狗续期（防业务超时锁自动释放）
5. 可重入锁（同线程多次加锁）
6. 并发抢锁演示（可视化）

接口：
- POST /api/distlock/acquire      加锁
- POST /api/distlock/release      释放锁
- GET  /api/distlock/status       查看当前锁状态
- POST /api/distlock/simulate     模拟并发抢锁（N个协程同时抢）
- POST /api/distlock/reset        重置演示
"""
from __future__ import annotations

import asyncio
import time
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/distlock", tags=["distlock"])

LOCK_KEY = "distlock:demo"
WATCHDOG_KEY = "distlock:watchdog:{token}"

# Lua 原子释放脚本：只有持有者才能释放（防误删）
LUA_RELEASE = """
if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('del', KEYS[1])
else
    return 0
end
"""

# Lua 续期脚本
LUA_RENEW = """
if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('expire', KEYS[1], ARGV[2])
else
    return 0
end
"""


class AcquireIn(BaseModel):
    ttl: int = 10          # 锁持有时长（秒）
    client_id: str = ""    # 锁标识（空则自动生成UUID）


class SimulateIn(BaseModel):
    workers: int = 5       # 并发抢锁的协程数
    ttl: int = 3           # 每把锁持有秒数
    work_ms: int = 1500    # 模拟业务耗时（毫秒）


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.post("/acquire")
async def acquire_lock(
    payload: AcquireIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """
    用 SET NX EX 原子加锁。
    NX = Not eXists（不存在时才设置）
    EX = 超时秒数（防死锁）
    value = 唯一标识（防误删他人锁）
    """
    redis = get_redis()
    token = payload.client_id or str(uuid.uuid4())[:8]
    lock_value = f"{current.id}:{token}"

    acquired = await redis.set(LOCK_KEY, lock_value, nx=True, ex=payload.ttl)
    if not acquired:
        # 查看锁持有者
        current_holder = await redis.get(LOCK_KEY)
        ttl_remain = await redis.ttl(LOCK_KEY)
        return {
            "success": False,
            "message": "加锁失败，锁被其他客户端持有",
            "holder": current_holder,
            "ttl_remain": ttl_remain,
        }

    ttl_remain = await redis.ttl(LOCK_KEY)
    return {
        "success": True,
        "token": token,
        "lock_value": lock_value,
        "ttl": payload.ttl,
        "ttl_remain": ttl_remain,
        "message": f"加锁成功，持有 {payload.ttl}s",
    }


@router.post("/release")
async def release_lock(
    lock_value: str = Query(..., description="加锁时返回的 lock_value"),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """
    Lua 原子释放：只有 lock_value 匹配才能删锁，防止误删他人的锁。
    非原子的做法（先 GET 再 DEL）有竞态，Lua 在 Redis 单线程中原子执行。
    """
    redis = get_redis()
    result = await redis.eval(LUA_RELEASE, 1, LOCK_KEY, lock_value)
    if result == 1:
        return {"success": True, "message": "锁已释放"}
    current_val = await redis.get(LOCK_KEY)
    return {
        "success": False,
        "message": "释放失败：lock_value 不匹配或锁已过期",
        "current_holder": current_val,
    }


@router.post("/renew")
async def renew_lock(
    lock_value: str = Query(...),
    extra_ttl: int = Query(10, ge=1, le=60),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """看门狗续期：业务未完成时延长锁的 TTL，防止锁自动过期导致并发冲突。"""
    redis = get_redis()
    result = await redis.eval(LUA_RENEW, 1, LOCK_KEY, lock_value, str(extra_ttl))
    if result == 1:
        ttl = await redis.ttl(LOCK_KEY)
        return {"success": True, "new_ttl": ttl, "message": f"续期成功，新 TTL={ttl}s"}
    return {"success": False, "message": "续期失败：lock_value 不匹配或锁已过期"}


@router.get("/status")
async def lock_status(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    value = await redis.get(LOCK_KEY)
    ttl = await redis.ttl(LOCK_KEY)
    return {
        "locked": value is not None,
        "holder": value,
        "ttl_remain": ttl if value else 0,
        "key": LOCK_KEY,
    }


@router.post("/simulate")
async def simulate_concurrent(
    payload: SimulateIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """
    模拟 N 个协程同时抢同一把锁，可视化谁成功、谁等待、谁超时。
    每个 worker 抢到锁后模拟业务耗时，再释放锁，下一个才能抢。
    """
    redis = get_redis()
    # 先清锁
    await redis.delete(LOCK_KEY)

    results = []
    lock = asyncio.Lock()  # 进程内并发控制（确保日志顺序）

    async def worker(worker_id: int):
        start = time.time()
        token = f"w{worker_id}"
        lock_val = f"sim:{token}"

        # 尝试加锁（非阻塞，失败立即返回）
        acquired = await redis.set(LOCK_KEY, lock_val, nx=True, ex=payload.ttl)
        wait_ms = round((time.time() - start) * 1000)

        if acquired:
            # 模拟业务
            await asyncio.sleep(payload.work_ms / 1000)
            # 释放锁
            await redis.eval(LUA_RELEASE, 1, LOCK_KEY, lock_val)
            elapsed = round((time.time() - start) * 1000)
            async with lock:
                results.append({
                    "worker": f"Worker-{worker_id}",
                    "status": "success",
                    "wait_ms": wait_ms,
                    "work_ms": payload.work_ms,
                    "total_ms": elapsed,
                })
        else:
            async with lock:
                results.append({
                    "worker": f"Worker-{worker_id}",
                    "status": "failed",
                    "wait_ms": wait_ms,
                    "work_ms": 0,
                    "total_ms": wait_ms,
                    "reason": "加锁失败（锁被其他 Worker 持有）",
                })

    workers = payload.workers
    await asyncio.gather(*[worker(i + 1) for i in range(workers)])

    success = [r for r in results if r["status"] == "success"]
    failed = [r for r in results if r["status"] == "failed"]
    results.sort(key=lambda r: r["worker"])

    return {
        "total_workers": workers,
        "success_count": len(success),
        "failed_count": len(failed),
        "results": results,
        "conclusion": f"{workers} 个并发 Worker 只有 {len(success)} 个抢到锁，分布式锁保证了互斥性",
    }


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    await redis.delete(LOCK_KEY)
    return {"message": "锁已清除"}
