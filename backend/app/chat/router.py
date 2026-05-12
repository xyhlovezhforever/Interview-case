"""
聊天路由。

- WebSocket `/api/chat/ws?token=...&room_id=lobby`: 长连接,token 鉴权后注册
- GET `/api/chat/history`: 离线/历史消息回放
"""
import json
import logging
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.service import decode_token, get_user_with_perms, collect_permissions
from app.chat.manager import ConnectionInfo, manager
from app.chat.models import ChatMessage
from app.core.db import SessionLocal, get_session
from app.core.deps import CurrentUser, require_permission

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.get("/history")
async def history(
    _user: Annotated[CurrentUser, Depends(require_permission("chat:send"))],
    session: Annotated[AsyncSession, Depends(get_session)],
    room_id: str = "lobby",
    limit: int = 50,
) -> list[dict]:
    stmt = (
        select(ChatMessage)
        .where(ChatMessage.room_id == room_id)
        .order_by(ChatMessage.id.desc())
        .limit(min(limit, 200))
    )
    rows = (await session.execute(stmt)).scalars().all()
    return [
        {
            "id": m.id,
            "user_id": m.user_id,
            "username": m.username,
            "content": m.content,
            "ts": m.created_at.isoformat(),
        }
        for m in reversed(rows)
    ]


@router.websocket("/ws")
async def chat_ws(websocket: WebSocket, token: str = Query(...), room_id: str = Query("lobby")) -> None:
    # 自行解析 token (WebSocket 不走 OAuth2 依赖)
    try:
        payload = decode_token(token)
        if payload.get("typ") != "access":
            raise ValueError("non-access token")
        user_id = int(payload["sub"])
    except (JWTError, KeyError, ValueError):
        await websocket.close(code=4401)
        return

    async with SessionLocal() as session:
        user = await get_user_with_perms(session, user_id)
        if user is None or "chat:send" not in collect_permissions(user):
            await websocket.close(code=4403)
            return
        username = user.username
        display_name = user.display_name or user.username

    await websocket.accept()
    conn = ConnectionInfo(ws=websocket, user_id=user_id, username=username, display_name=display_name)
    await manager.connect(room_id, conn)

    try:
        while True:
            text = await websocket.receive_text()
            try:
                data = json.loads(text)
            except json.JSONDecodeError:
                continue

            # 心跳
            if data.get("type") == "ping":
                await websocket.send_text(json.dumps({"type": "pong", "ts": datetime.utcnow().isoformat()}))
                continue

            content = (data.get("content") or "").strip()
            if not content or len(content) > 1000:
                continue

            # 落库
            async with SessionLocal() as session:
                msg = ChatMessage(room_id=room_id, user_id=user_id, username=username, content=content)
                session.add(msg)
                await session.commit()
                await session.refresh(msg)
                msg_id = msg.id
                ts = msg.created_at.isoformat()

            # 扇出广播 (生产环境这里改成 redis.publish(channel, payload))
            await manager.broadcast(
                room_id,
                {
                    "type": "message",
                    "id": msg_id,
                    "user_id": user_id,
                    "username": username,
                    "display_name": display_name,
                    "content": content,
                    "ts": ts,
                },
            )
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.exception("ws loop error: %s", e)
    finally:
        await manager.disconnect(room_id, conn)
