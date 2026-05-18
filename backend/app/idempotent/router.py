"""
表单防重复提交 + 幂等性演示。

核心技术：
1. 幂等 Token（Idempotency Key）：前端每次打开表单生成唯一 token，
   提交时带上 token，服务端用 Redis SETNX 保证只处理一次。
2. 按钮 loading 防抖：前端提交后禁用按钮，避免用户多次点击。
3. 表单实时校验：字段级校验（邮箱格式、手机号、金额范围等）。

接口：
- GET  /api/idempotent/token       获取一次性幂等 token
- POST /api/idempotent/submit      提交订单（带 idempotency_key）
- GET  /api/idempotent/orders      查看已提交的订单列表
- POST /api/idempotent/reset       清空演示数据

设计要点：
- SETNX idempotency:{token} EX 300  ← 核心原子操作
- 相同 token 第二次提交直接返回第一次的结果（不重复处理）
- 生产中 token 应由服务端签发（防伪造），前端不可自生成
"""
from __future__ import annotations

import asyncio
import json
import random
import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, field_validator

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/idempotent", tags=["idempotent"])

_orders: list[dict] = []


# ─── Schemas ─────────────────────────────────────────────────────────────────

class OrderIn(BaseModel):
    idempotency_key: str
    product: str
    quantity: int
    amount: float
    email: str
    phone: str

    @field_validator("quantity")
    @classmethod
    def qty_positive(cls, v: int) -> int:
        if v <= 0:
            raise ValueError("数量必须大于 0")
        return v

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("金额必须大于 0")
        if v > 1_000_000:
            raise ValueError("单笔金额不得超过 100 万")
        return v

    @field_validator("phone")
    @classmethod
    def phone_format(cls, v: str) -> str:
        import re
        if not re.match(r"^1[3-9]\d{9}$", v):
            raise ValueError("手机号格式不正确")
        return v


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/token")
async def get_token(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """颁发一个幂等 token（UUID4，有效期 5 分钟）。"""
    token = str(uuid.uuid4())
    redis = get_redis()
    await redis.setex(f"idem:issued:{token}", 300, "1")
    return {"token": token, "expires_in": 300}


@router.post("/submit")
async def submit_order(
    payload: OrderIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """
    幂等提交：
    1. 检查 token 是否由服务端颁发（防伪造）
    2. SETNX 抢锁：已存在则返回第一次的结果
    3. 处理订单（模拟 500ms 耗时）
    4. 保存结果，供重复提交复用
    """
    redis = get_redis()
    token = payload.idempotency_key

    # 校验 token 合法性
    if not await redis.exists(f"idem:issued:{token}"):
        raise HTTPException(400, "idempotency_key 无效或已过期，请重新获取")

    result_key = f"idem:result:{token}"
    lock_key = f"idem:lock:{token}"

    # 检查是否已有结果（重复提交直接返回）
    cached = await redis.get(result_key)
    if cached:
        result = json.loads(cached)
        result["_idempotent_replay"] = True  # 标记为重放
        return result

    # SETNX 抢处理锁（防并发重复处理）
    acquired = await redis.set(lock_key, "1", nx=True, ex=60)
    if not acquired:
        # 锁被占用：等待结果
        for _ in range(10):
            await asyncio.sleep(0.1)
            cached = await redis.get(result_key)
            if cached:
                result = json.loads(cached)
                result["_idempotent_replay"] = True
                return result
        raise HTTPException(409, "订单处理中，请稍后重试")

    try:
        # 模拟订单处理（500ms）
        await asyncio.sleep(0.5)

        # 10% 概率模拟处理失败
        if random.random() < 0.1:
            raise HTTPException(500, "支付网关超时，请重试（幂等 token 仍有效，可直接重提）")

        order_id = f"ORD-{uuid.uuid4().hex[:8].upper()}"
        result = {
            "order_id": order_id,
            "product": payload.product,
            "quantity": payload.quantity,
            "amount": payload.amount,
            "email": payload.email,
            "status": "success",
            "created_at": datetime.utcnow().isoformat(),
            "_idempotent_replay": False,
        }
        _orders.append({**result, "user_id": current.id})

        # 保存结果，供重复提交使用（TTL 5 分钟）
        await redis.setex(result_key, 300, json.dumps(result))
        return result
    except HTTPException:
        raise
    finally:
        await redis.delete(lock_key)


@router.get("/orders")
async def list_orders(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {"orders": list(reversed(_orders[-20:])), "total": len(_orders)}


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    _orders.clear()
    redis = get_redis()
    # 清理所有 idem: 前缀 key（演示用）
    keys = await redis.keys("idem:*")
    if keys:
        await redis.delete(*keys)
    return {"message": "已重置"}
