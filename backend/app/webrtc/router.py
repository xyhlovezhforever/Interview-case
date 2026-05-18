"""
WebRTC 信令服务（纯转发，不解析 SDP/ICE 内容）。

协议
----
客户端 → 服务端（JSON 文本）
- {"type": "offer", "sdp": "..."}
- {"type": "answer", "sdp": "..."}
- {"type": "ice", "candidate": {...}}
- {"type": "bye"}                  # 主动挂断
- {"type": "ping"}

服务端 → 客户端
- 上面的 type 原样转发给同 room 另一方，附加 "from": <user_id>
- {"type": "peer-joined", "user_id": ..., "username": "..."}
- {"type": "peer-left", "user_id": ...}
- {"type": "room-full"}             # 已经有 2 个连接时第三个会被拒绝
- {"type": "ready"}                 # 房间里已经有对端，可以发起 offer
- {"type": "pong"}

房间约束
--------
本演示限制每个 room 最多 2 个连接（1v1）。第 3 个连接进来会收到 room-full
并立刻被关闭。生产中多人通话需要 SFU/MCU 转发服务器。
"""
import asyncio
import json
import logging
from collections import defaultdict
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from jose import JWTError

from app.auth.service import decode_token, get_user_with_perms
from app.core.db import SessionLocal

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/webrtc", tags=["webrtc"])


@dataclass
class Peer:
    ws: WebSocket
    user_id: int
    username: str
    display_name: str


class SignalRoom:
    def __init__(self) -> None:
        self.peers: list[Peer] = []
        self.lock = asyncio.Lock()


_rooms: dict[str, SignalRoom] = defaultdict(SignalRoom)


async def _send(ws: WebSocket, payload: dict[str, Any]) -> None:
    try:
        await ws.send_text(json.dumps(payload, ensure_ascii=False))
    except Exception:
        pass


@router.websocket("/ws")
async def webrtc_ws(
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

    state = _rooms[room]

    await websocket.accept()
    async with state.lock:
        if len(state.peers) >= 2:
            await _send(websocket, {"type": "room-full"})
            await websocket.close(code=4001)
            return
        me = Peer(ws=websocket, user_id=user_id, username=username, display_name=display_name)
        state.peers.append(me)
        other = next((p for p in state.peers if p is not me), None)

    if other is not None:
        # 告诉新加入者：房间已经有对端，可以发起 offer
        await _send(websocket, {
            "type": "ready",
            "peer": {"user_id": other.user_id, "username": other.username, "display_name": other.display_name},
        })
        # 告诉先到者：有人加入了
        await _send(other.ws, {
            "type": "peer-joined",
            "user_id": user_id,
            "username": username,
            "display_name": display_name,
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
                await _send(websocket, {"type": "pong"})
                continue

            if mtype not in {"offer", "answer", "ice", "bye"}:
                continue

            # 找到对端
            async with state.lock:
                peer = next((p for p in state.peers if p is not me), None)

            if peer is None:
                continue

            # 原样转发，附加发送者标识
            forward = dict(msg)
            forward["from"] = user_id
            await _send(peer.ws, forward)
    except WebSocketDisconnect:
        pass
    except Exception as e:  # noqa: BLE001
        logger.exception("webrtc ws error: %s", e)
    finally:
        async with state.lock:
            if me in state.peers:
                state.peers.remove(me)
            peer = state.peers[0] if state.peers else None
        if peer is not None:
            await _send(peer.ws, {"type": "peer-left", "user_id": user_id})
