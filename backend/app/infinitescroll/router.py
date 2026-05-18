"""
无限滚动（Infinite Scroll）演示 API。

接口：
- GET /api/infinitescroll/feed    游标分页获取内容流
  ?cursor=<上次最后一条ID>&limit=10

设计要点：
- 使用游标分页（keyset pagination），而非 offset 分页
- 游标 = 上一页最后一条的 ID（或时间戳），下一页查 ID < cursor
- 优点：O(log N)，不受 offset 增大影响；不会因为新增内容而错位
- 返回 has_more 和 next_cursor 供前端判断是否还有更多
"""
from __future__ import annotations

import hashlib
import random
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/infinitescroll", tags=["infinitescroll"])

# ─── 伪随机内容生成（根据 ID 确定性，无需 DB） ──────────────────────────────────

TOTAL_ITEMS = 200  # 演示数据集大小

_AUTHORS = ["Alice 🧑‍💻", "Bob 👨‍🎨", "Carol 👩‍🔬", "David 🧑‍💼", "Eve 🧑‍🍳",
            "Frank 🧑‍🏫", "Grace 👩‍🚀", "Henry 🧑‍🔧", "Iris 👩‍⚕️", "Jack 🧑‍🎤"]

_TOPICS = ["#Redis", "#React", "#MySQL", "#Kubernetes", "#WebSocket",
           "#JWT", "#Python", "#TypeScript", "#Golang", "#系统设计"]

_CONTENTS = [
    "深入理解 {} 的底层原理，一文讲清楚！",
    "{} 最容易踩的 5 个坑，你中了几个？",
    "如何用 {} 把系统性能提升 10 倍？",
    "{} 面试必考知识点，整理好了直接背！",
    "用 {} 实现高并发系统，分享我的实战经验",
    "从零搭建基于 {} 的微服务架构",
    "{} vs 其他方案：全面对比，帮你做选择",
    "生产环境 {} 踩坑实录，差点被开除",
    "{} 进阶指南，从入门到精通",
    "面试官最爱问的 {} 问题，答案在这里",
]

_IMAGES = [None, None, None, "🖼️", None, None, "📊", None, "🎨", None]  # 部分有图


def _item(item_id: int) -> dict:
    seed = item_id * 2654435761 & 0xFFFFFFFF
    author = _AUTHORS[seed % len(_AUTHORS)]
    topic = _TOPICS[(seed >> 4) % len(_TOPICS)]
    template = _CONTENTS[(seed >> 8) % len(_CONTENTS)]
    content = template.format(topic)
    has_image = _IMAGES[(seed >> 12) % len(_IMAGES)]
    likes = (seed >> 16) % 500
    comments = (seed >> 20) % 80
    # 时间：越新 ID 越新（逆序）
    minutes_ago = (TOTAL_ITEMS - item_id) * 3
    return {
        "id": item_id,
        "author": author,
        "topic": topic,
        "content": content,
        "has_image": has_image,
        "likes": likes,
        "comments": comments,
        "minutes_ago": minutes_ago,
    }


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/feed")
async def get_feed(
    cursor: int | None = Query(None, description="上页最后一条 ID，首页不传"),
    limit: int = Query(10, ge=1, le=30),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """
    游标分页：返回 ID < cursor 的最近 limit 条（按 ID 倒序 = 最新在前）。
    首页 cursor=None，下一页把上页最后一条的 ID 传来。
    """
    if cursor is None:
        # 首页：从最新（最大 ID）开始
        start_id = TOTAL_ITEMS - 1
    else:
        start_id = cursor - 1  # ID < cursor

    if start_id < 0:
        return {"items": [], "has_more": False, "next_cursor": None}

    end_id = max(-1, start_id - limit)
    items = [_item(i) for i in range(start_id, end_id, -1)]

    has_more = end_id >= 0
    next_cursor = items[-1]["id"] if items and has_more else None

    return {
        "items": items,
        "has_more": has_more,
        "next_cursor": next_cursor,
        "total": TOTAL_ITEMS,
    }
