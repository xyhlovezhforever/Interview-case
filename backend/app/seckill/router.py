from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.deps import CurrentUser, require_permission
from app.seckill.service import (
    SeckillResult,
    list_products,
    list_user_orders,
    try_seckill,
    warmup_product,
)

router = APIRouter(prefix="/api/seckill", tags=["seckill"])


class WarmupIn(BaseModel):
    name: str = Field(default="iPhone 16 Pro 限时秒杀", max_length=128)
    price_cents: int = Field(default=799900, ge=0)
    stock: int = Field(default=10, ge=1, le=10000)
    start_in_seconds: int = Field(default=5, ge=0, description="距活动开始秒数")
    duration_seconds: int = Field(default=300, ge=10, description="持续时长")


@router.post("/admin/warmup")
async def admin_warmup(
    payload: WarmupIn,
    _admin: Annotated[CurrentUser, Depends(require_permission("seckill:manage"))],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    now = datetime.utcnow()
    start_at = now + timedelta(seconds=payload.start_in_seconds)
    end_at = start_at + timedelta(seconds=payload.duration_seconds)
    p = await warmup_product(session, payload.name, payload.price_cents, payload.stock, start_at, end_at)
    return {
        "id": p.id,
        "name": p.name,
        "stock": payload.stock,
        "start_at": start_at.isoformat(),
        "end_at": end_at.isoformat(),
    }


@router.get("/activities")
async def get_activities(
    _user: Annotated[CurrentUser, Depends(require_permission("seckill:join"))],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[dict]:
    return await list_products(session)


@router.post("/join/{product_id}")
async def join(
    product_id: int,
    current: Annotated[CurrentUser, Depends(require_permission("seckill:join"))],
) -> dict:
    resp = await try_seckill(product_id, current.id)
    body = {"result": resp.result.value, "message": resp.message}
    if resp.order_no:
        body["order_no"] = resp.order_no
    if resp.remaining is not None:
        body["remaining"] = resp.remaining
    if resp.result != SeckillResult.OK:
        # 用 4xx 让前端识别业务错误,但带上 body
        raise HTTPException(status_code=409, detail=body)
    return body


@router.get("/orders/me")
async def my_orders(
    current: Annotated[CurrentUser, Depends(require_permission("seckill:join"))],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[dict]:
    return await list_user_orders(session, current.id)
