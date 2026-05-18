"""
协同编辑 WebSocket 连接管理（教学版 Yjs 转发协议）。

设计要点
--------
- 每个 room 持有：连接列表 + Yjs 增量更新历史（bytes 列表）
- 新连接接入：把历史增量按顺序发回，客户端 Yjs 自动 mergeUpdate
- 客户端发来一条增量（二进制）→ 落库历史 + 广播给同房间其它连接
- 同一进程内存广播；多进程版本可参考 chat 模块切到 Redis Pub/Sub

简化说明
--------
官方 y-websocket 走的是 sync step1/step2 + awareness 协议（complex）。
这里我们走最朴素的「全量 replay + 增量广播」，方便面试讲清楚 CRDT
本质：增量按任意顺序合并都收敛。awareness（远端光标）放在独立 JSON
通道，避免和数据增量混在一起。
"""
from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from fastapi import WebSocket


@dataclass
class CollabConnection:
    ws: WebSocket
    user_id: int
    username: str
    display_name: str
    color: str
    joined_at: datetime = field(default_factory=datetime.utcnow)


@dataclass
class RoomState:
    connections: list[CollabConnection] = field(default_factory=list)
    # Yjs 增量历史。新连接接入时回放全部增量，客户端合并后就拿到当前 doc 状态。
    # 演示版本不做压缩；生产应用应该定期 snapshot + 截断历史。
    updates: list[bytes] = field(default_factory=list)


class CollabManager:
    def __init__(self) -> None:
        self._rooms: dict[str, RoomState] = defaultdict(RoomState)
        self._lock = asyncio.Lock()

    async def join(self, room_id: str, conn: CollabConnection) -> RoomState:
        async with self._lock:
            room = self._rooms[room_id]
            room.connections.append(conn)
        return room

    async def leave(self, room_id: str, conn: CollabConnection) -> None:
        async with self._lock:
            room = self._rooms.get(room_id)
            if not room:
                return
            if conn in room.connections:
                room.connections.remove(conn)

    async def append_update(self, room_id: str, update: bytes) -> list[CollabConnection]:
        """记录增量并返回需要广播的目标（不含发送者）— 调用方自行排除发送者。"""
        async with self._lock:
            room = self._rooms[room_id]
            room.updates.append(update)
            return list(room.connections)

    async def online_users(self, room_id: str) -> list[dict[str, Any]]:
        room = self._rooms.get(room_id)
        if not room:
            return []
        seen: dict[int, dict[str, Any]] = {}
        for c in room.connections:
            seen[c.user_id] = {
                "user_id": c.user_id,
                "username": c.username,
                "display_name": c.display_name,
                "color": c.color,
            }
        return list(seen.values())

    async def broadcast_json(self, room_id: str, payload: dict[str, Any], *, exclude: CollabConnection | None = None) -> None:
        text = json.dumps(payload, ensure_ascii=False)
        room = self._rooms.get(room_id)
        if not room:
            return
        for conn in list(room.connections):
            if conn is exclude:
                continue
            try:
                await conn.ws.send_text(text)
            except Exception:
                pass


manager = CollabManager()
