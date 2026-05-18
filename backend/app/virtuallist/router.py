"""
虚拟列表演示 API。

接口：
- GET /api/virtuallist/items        分页查询数据
- GET /api/virtuallist/stats        数据集统计信息

设计要点：
- 后端模拟一个包含 1,000,000 条记录的"日志数据集"
- 接口支持 offset + limit 分页，返回真实行数据
- 前端用虚拟列表技术（只渲染可视区域内的 DOM 节点）来展示
- 每行高度固定 40px，只渲染 ~20 行 DOM，但可滚动浏览全部 100 万行
"""
from __future__ import annotations

import hashlib
import random
import time
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/virtuallist", tags=["virtuallist"])

# ─── 伪随机行生成（根据 index 确定性生成，无需存数据库） ─────────────────────────────

TOTAL_ROWS = 1_000_000

_LEVELS = ["DEBUG", "INFO", "WARN", "ERROR"]
_SERVICES = ["auth-svc", "order-svc", "payment-svc", "notify-svc", "gateway", "scheduler"]
_MSGS = [
    "Request processed successfully",
    "Cache miss, querying database",
    "Token validated",
    "Rate limit check passed",
    "Background job enqueued",
    "Connection pool exhausted, waiting...",
    "Retry attempt 1 of 3",
    "Circuit breaker OPEN, fallback triggered",
    "Slow query detected: 1.23s",
    "Heap usage: 78%",
    "GC pause: 45ms",
    "WebSocket connection closed normally",
]


def _row(index: int) -> dict:
    """根据 index 确定性生成一条日志行（无随机，可重复）。"""
    seed = index * 2654435761 & 0xFFFFFFFF  # 简单哈希
    level = _LEVELS[seed % len(_LEVELS)]
    service = _SERVICES[(seed >> 4) % len(_SERVICES)]
    msg = _MSGS[(seed >> 8) % len(_MSGS)]
    ts_offset = index * 100  # 每条相差 100ms
    ts = 1700000000000 + ts_offset  # ms
    return {
        "index": index,
        "ts": ts,
        "level": level,
        "service": service,
        "msg": msg,
        "trace_id": f"{seed:08x}-{(seed ^ 0xDEAD) & 0xFFFF:04x}",
    }


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/items")
async def get_items(
    offset: int = Query(0, ge=0, lt=TOTAL_ROWS),
    limit: int = Query(50, ge=1, le=200),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """获取指定偏移量开始的行数据。前端虚拟列表按需拉取。"""
    end = min(offset + limit, TOTAL_ROWS)
    rows = [_row(i) for i in range(offset, end)]
    return {
        "offset": offset,
        "limit": limit,
        "total": TOTAL_ROWS,
        "rows": rows,
    }


@router.get("/stats")
async def stats(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {
        "total": TOTAL_ROWS,
        "row_height": 40,
        "description": f"共 {TOTAL_ROWS:,} 条日志，每行 40px，总高度 {TOTAL_ROWS * 40:,}px = {TOTAL_ROWS * 40 / 1000:.0f}m",
    }
