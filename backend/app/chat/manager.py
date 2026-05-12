"""
WebSocket 连接管理 + 房间扇出。

讲解:
- 单进程内: 每房间维护 [WebSocket] 列表,广播时遍历推送
- 多进程扩展: 每进程订阅 Redis Pub/Sub channel `chat:room:{room_id}`,
  收到自己进程的消息 → PUBLISH;subscriber 回调 → 推给本进程 WS
- Demo 实现: 单进程内存广播(讲解里给出多进程版本代码)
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
class ConnectionInfo:
    ws: WebSocket
    user_id: int
    username: str
    display_name: str
    joined_at: datetime = field(default_factory=datetime.utcnow)


class ChatManager:
    def __init__(self) -> None:
        self._rooms: dict[str, list[ConnectionInfo]] = defaultdict(list)
        self._lock = asyncio.Lock()

    async def connect(self, room_id: str, conn: ConnectionInfo) -> None:
        async with self._lock:
            self._rooms[room_id].append(conn)
        await self.broadcast(
            room_id,
            {
                "type": "system",
                "event": "join",
                "username": conn.username,
                "display_name": conn.display_name,
                "online": await self.online_users(room_id),
                "ts": datetime.utcnow().isoformat(),
            },
        )

    async def disconnect(self, room_id: str, conn: ConnectionInfo) -> None:
        async with self._lock:
            if conn in self._rooms[room_id]:
                self._rooms[room_id].remove(conn)
        await self.broadcast(
            room_id,
            {
                "type": "system",
                "event": "leave",
                "username": conn.username,
                "display_name": conn.display_name,
                "online": await self.online_users(room_id),
                "ts": datetime.utcnow().isoformat(),
            },
        )

    async def online_users(self, room_id: str) -> list[dict[str, Any]]:
        # 同一 user_id 多连接时去重
        seen = {}
        for c in self._rooms.get(room_id, []):
            seen[c.user_id] = {"user_id": c.user_id, "username": c.username, "display_name": c.display_name}
        return list(seen.values())

    async def broadcast(self, room_id: str, payload: dict[str, Any]) -> None:
        text = json.dumps(payload, ensure_ascii=False)
        targets = list(self._rooms.get(room_id, []))  # 拷贝避免遍历时修改
        for conn in targets:
            try:
                await conn.ws.send_text(text)
            except Exception:
                # 单个连接异常不影响其它;统一在 disconnect 处理
                pass


# 模块单例
manager = ChatManager()
