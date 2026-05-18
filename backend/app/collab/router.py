"""
协同编辑 WebSocket 路由。

协议（教学版本，非官方 y-websocket）
------------------------------------
所有消息都是 JSON 文本：

客户端 → 服务端
- {"type": "sync-request"}             # 请求全量历史增量
- {"type": "update", "data": "<b64>"}  # 提交一条 Yjs binary update（base64 编码）
- {"type": "awareness", "state": {...}} # 用户感知信息（光标位置、选区等）
- {"type": "ping"}

服务端 → 客户端
- {"type": "sync-replay", "updates": ["<b64>", ...]}  # 历史增量回放
- {"type": "update", "data": "<b64>", "from": <user_id>}
- {"type": "awareness", "state": {...}, "from": <user_id>}
- {"type": "presence", "online": [...]}                # 在线用户列表
- {"type": "system", "event": "join"|"leave", "username": "...", "online": [...]}
- {"type": "pong"}
"""
import base64
import json
import logging
import random
from datetime import datetime

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from jose import JWTError

from app.auth.service import decode_token, get_user_with_perms
from app.collab.manager import CollabConnection, manager
from app.core.db import SessionLocal

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/collab", tags=["collab"])


# 为每个用户分配一个稳定的彩色光标（按 user_id 哈希到调色板）
_PALETTE = [
    "#4f46e5", "#10b981", "#f59e0b", "#ef4444", "#06b6d4",
    "#8b5cf6", "#ec4899", "#14b8a6", "#f97316", "#0ea5e9",
]


def _pick_color(user_id: int) -> str:
    return _PALETTE[user_id % len(_PALETTE)]


@router.websocket("/ws")
async def collab_ws(
    websocket: WebSocket,
    token: str = Query(...),
    room: str = Query("default"),
) -> None:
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
        if user is None:
            await websocket.close(code=4403)
            return
        username = user.username
        display_name = user.display_name or user.username

    await websocket.accept()
    conn = CollabConnection(
        ws=websocket,
        user_id=user_id,
        username=username,
        display_name=display_name,
        color=_pick_color(user_id),
    )

    # 加入 room，先回放历史增量（不广播，定向给当前连接）
    room_state = await manager.join(room, conn)
    if room_state.updates:
        await websocket.send_text(json.dumps({
            "type": "sync-replay",
            "updates": [base64.b64encode(u).decode("ascii") for u in room_state.updates],
        }))

    # 通知其它人有人加入 + 同步当前在线
    online = await manager.online_users(room)
    await manager.broadcast_json(room, {
        "type": "system",
        "event": "join",
        "user_id": user_id,
        "username": username,
        "display_name": display_name,
        "color": conn.color,
        "online": online,
        "ts": datetime.utcnow().isoformat(),
    })

    try:
        while True:
            text = await websocket.receive_text()
            try:
                msg = json.loads(text)
            except json.JSONDecodeError:
                continue
            mtype = msg.get("type")

            if mtype == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
                continue

            if mtype == "update":
                raw = msg.get("data")
                if not isinstance(raw, str):
                    continue
                try:
                    update_bytes = base64.b64decode(raw)
                except Exception:
                    continue
                targets = await manager.append_update(room, update_bytes)
                payload_out = json.dumps({"type": "update", "data": raw, "from": user_id})
                for c in targets:
                    if c is conn:
                        continue
                    try:
                        await c.ws.send_text(payload_out)
                    except Exception:
                        pass
                continue

            if mtype == "awareness":
                # 远端光标/选区，不入历史，直接转发
                state = msg.get("state") or {}
                await manager.broadcast_json(
                    room,
                    {
                        "type": "awareness",
                        "from": user_id,
                        "username": username,
                        "display_name": display_name,
                        "color": conn.color,
                        "state": state,
                    },
                    exclude=conn,
                )
                continue
    except WebSocketDisconnect:
        pass
    except Exception as e:  # noqa: BLE001
        logger.exception("collab ws error: %s", e)
    finally:
        await manager.leave(room, conn)
        online = await manager.online_users(room)
        await manager.broadcast_json(room, {
            "type": "system",
            "event": "leave",
            "user_id": user_id,
            "username": username,
            "display_name": display_name,
            "online": online,
            "ts": datetime.utcnow().isoformat(),
        })
