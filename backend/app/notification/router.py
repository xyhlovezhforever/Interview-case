"""
消息通知中心：站内信 + 已读/未读管理 + SSE 实时推送。

设计要点：
- 消息存 SQLite（notification 表）
- 未读计数存 Redis（HINCRBY，O(1) 读写）
- 有新消息时通过 SSE 推送给对应用户
- 支持批量已读、全部已读
"""
from __future__ import annotations

import asyncio
import json
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, Boolean, select
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, SessionLocal, get_session
from app.core.deps import CurrentUser, get_current_user, require_role
from app.core.fake_redis import get_redis
from sqlalchemy.ext.asyncio import AsyncSession
from jose import jwt as jose_jwt

router = APIRouter(prefix="/api/notification", tags=["notification"])

# SSE 推送：每个用户的等待队列（进程内）
_user_queues: dict[int, list[asyncio.Queue]] = {}

UNREAD_KEY = "notif:unread:{uid}"


# ─── Model ────────────────────────────────────────
class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    type: Mapped[str] = mapped_column(String(32), default="info")  # info/success/warning/error
    title: Mapped[str] = mapped_column(String(128))
    content: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str] = mapped_column(String(256), default="")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


# ─── Schemas ──────────────────────────────────────
class SendIn(BaseModel):
    user_id: int
    type: str = "info"
    title: str
    content: str = ""
    link: str = ""


class ReadIn(BaseModel):
    ids: list[int] = []   # 空列表 = 全部已读


# ─── Helpers ──────────────────────────────────────
async def _push_to_user(user_id: int, payload: dict) -> None:
    """向用户的所有 SSE 队列推一条消息。"""
    for q in _user_queues.get(user_id, []):
        await q.put(payload)


async def _incr_unread(user_id: int, delta: int = 1) -> int:
    redis = get_redis()
    key = UNREAD_KEY.format(uid=user_id)
    if delta >= 0:
        new = await redis.hincrby("notif:unread", str(user_id), delta)
    else:
        new = max(0, int(await redis.hget("notif:unread", str(user_id)) or 0) + delta)
        await redis.hset("notif:unread", str(user_id), new)
    return int(new)


def _row_to_dict(n: Notification) -> dict:
    return {
        "id": n.id, "type": n.type, "title": n.title,
        "content": n.content, "link": n.link,
        "is_read": n.is_read, "created_at": n.created_at.isoformat(),
    }


# ─── Routes ───────────────────────────────────────
@router.get("/list")
async def list_notifications(
    current: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    unread_only: bool = False,
    limit: int = Query(20, le=100),
) -> dict:
    stmt = select(Notification).where(Notification.user_id == current.id).order_by(Notification.id.desc()).limit(limit)
    if unread_only:
        stmt = stmt.where(Notification.is_read == False)  # noqa: E712
    rows = (await session.execute(stmt)).scalars().all()

    redis = get_redis()
    unread_count = int(await redis.hget("notif:unread", str(current.id)) or 0)

    return {
        "items": [_row_to_dict(r) for r in rows],
        "unread_count": unread_count,
    }


@router.post("/read")
async def mark_read(
    payload: ReadIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    if payload.ids:
        stmt = select(Notification).where(
            Notification.user_id == current.id,
            Notification.id.in_(payload.ids),
            Notification.is_read == False,  # noqa: E712
        )
    else:
        stmt = select(Notification).where(
            Notification.user_id == current.id,
            Notification.is_read == False,  # noqa: E712
        )

    rows = (await session.execute(stmt)).scalars().all()
    count = len(rows)
    for r in rows:
        r.is_read = True
    await session.commit()

    redis = get_redis()
    cur = int(await redis.hget("notif:unread", str(current.id)) or 0)
    await redis.hset("notif:unread", str(current.id), max(0, cur - count))

    return {"marked": count}


@router.post("/send")
async def send_notification(
    payload: SendIn,
    _admin: Annotated[CurrentUser, Depends(require_role("admin"))],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    """管理员发送站内信。"""
    notif = Notification(
        user_id=payload.user_id,
        type=payload.type,
        title=payload.title,
        content=payload.content,
        link=payload.link,
    )
    session.add(notif)
    await session.commit()
    await session.refresh(notif)

    unread = await _incr_unread(payload.user_id)
    data = _row_to_dict(notif)
    data["unread_count"] = unread
    await _push_to_user(payload.user_id, data)

    return {"id": notif.id, "message": "已发送"}


@router.get("/stream")
async def notification_stream(
    token: str = Query(...),
) -> StreamingResponse:
    """SSE：用户订阅自己的实时通知推送。"""
    from app.core.config import settings
    try:
        payload = jose_jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        user_id = int(payload["sub"])
    except Exception:
        async def _err():
            yield 'event: error\ndata: {"detail":"invalid token"}\n\n'
        return StreamingResponse(_err(), media_type="text/event-stream")

    q: asyncio.Queue = asyncio.Queue()
    _user_queues.setdefault(user_id, []).append(q)

    async def _gen():
        try:
            # 连接时先推一次未读数
            redis = get_redis()
            unread = int(await redis.hget("notif:unread", str(user_id)) or 0)
            yield f"data: {json.dumps({'type':'connected','unread_count':unread})}\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=30)
                    yield f"data: {json.dumps(msg)}\n\n"
                except asyncio.TimeoutError:
                    yield "data: {\"type\":\"heartbeat\"}\n\n"
        finally:
            queues = _user_queues.get(user_id, [])
            if q in queues:
                queues.remove(q)

    return StreamingResponse(_gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/demo/send-batch")
async def demo_send_batch(
    current: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    """演示用：给当前用户发一批不同类型的通知。"""
    demos = [
        ("success", "秒杀订单已生成", "您的订单 #A2026051200001 已成功创建，请在30分钟内完成支付", "/seckill"),
        ("info",    "系统维护通知",   "本周六凌晨 2:00-4:00 进行系统升级，请提前做好安排", ""),
        ("warning", "账户安全提醒",   "检测到您的账号在新设备登录，如非本人操作请立即修改密码", "/auth-demo"),
        ("error",   "支付失败",       "订单 #B2026051200002 支付失败，银行卡余额不足，请更换支付方式", ""),
    ]
    ids = []
    for type_, title, content, link in demos:
        n = Notification(user_id=current.id, type=type_, title=title, content=content, link=link)
        session.add(n)
        await session.flush()
        ids.append(n.id)
    await session.commit()

    redis = get_redis()
    await redis.hincrby("notif:unread", str(current.id), len(demos))

    for n_id in ids:
        async with SessionLocal() as s:
            row = (await s.execute(select(Notification).where(Notification.id == n_id))).scalar_one()
            d = _row_to_dict(row)
            d["unread_count"] = int(await redis.hget("notif:unread", str(current.id)) or 0)
            await _push_to_user(current.id, d)

    return {"sent": len(demos), "ids": ids}
