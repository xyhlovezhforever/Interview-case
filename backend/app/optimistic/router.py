"""
乐观更新（Optimistic UI）演示。

场景：社交动态的点赞 / 收藏 / 关注 —— 用户点击后前端立即响应（不等服务器），
服务器处理失败时自动回滚 UI。

接口：
- GET  /api/optimistic/posts          获取帖子列表
- POST /api/optimistic/posts/{id}/like    点赞 / 取消点赞
- POST /api/optimistic/posts/{id}/collect 收藏 / 取消收藏
- POST /api/optimistic/simulate-fail      切换"模拟失败"开关（演示回滚用）
- GET  /api/optimistic/failure-rate       查看当前失败率配置

设计要点：
- 后端接口是幂等的：重复点赞等于取消点赞
- 通过 fail_rate 参数模拟网络/服务器故障
- 前端乐观更新：点击后先改本地 state，再等服务器确认，失败则 revert
"""
from __future__ import annotations

import random
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/optimistic", tags=["optimistic"])

# ─── 内存数据 ─────────────────────────────────────────────────────────────────

_posts: list[dict] = [
    {
        "id": i,
        "author": ["Alice", "Bob", "Carol", "David", "Eve"][i % 5],
        "avatar": ["🧑‍💻", "👩‍🎨", "👨‍🔬", "👩‍💼", "🧑‍🍳"][i % 5],
        "content": [
            "今天优化了一个 Redis 慢查询，QPS 从 800 提升到 12000，感觉很棒！",
            "分享一个 React 18 并发渲染的小坑：useLayoutEffect 在服务端渲染时不会执行",
            "为什么 TCP 握手要三次？两次不行吗？因为服务端也需要确认自己的发送能力。",
            "Kubernetes 新手必踩坑：ConfigMap 修改后 Pod 不会自动重启，需要配合 Reloader",
            "今天面试问到了「虚拟 DOM diff 算法」，讲了 30 分钟，希望过了 🤞",
            "分库分表之后跨库 JOIN 怎么解决？ 1. 业务拆分避免 2. 冗余字段 3. 数据聚合层",
            "WebSocket vs SSE，简单说：双向通信用 WS，服务端单向推送用 SSE（更轻量）",
            "Golang 的 goroutine 和 Python asyncio 的协程本质区别：Go 是 M:N 调度，Python 是单线程事件循环",
            "JWT 别把敏感信息放 payload！Base64 解码谁都能看，payload 只是签名防篡改，不是加密",
            "MySQL EXPLAIN 看到 Using filesort 就该优化了，通常加复合索引能消掉",
        ][i % 10],
        "likes": random.randint(5, 200),
        "collects": random.randint(0, 50),
        "liked_by": set(),       # user_id set
        "collected_by": set(),   # user_id set
        "created_at": datetime(2026, 5, i % 18 + 1).isoformat(),
    }
    for i in range(10)
]

# 全局失败率（演示用，0.0 = 不失败，1.0 = 100% 失败）
_fail_rate: float = 0.0


# ─── Schemas ─────────────────────────────────────────────────────────────────

class FailRateIn(BaseModel):
    rate: float  # 0.0 ~ 1.0


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _post_view(post: dict, user_id: int) -> dict:
    return {
        "id": post["id"],
        "author": post["author"],
        "avatar": post["avatar"],
        "content": post["content"],
        "likes": post["likes"],
        "collects": post["collects"],
        "liked": user_id in post["liked_by"],
        "collected": user_id in post["collected_by"],
        "created_at": post["created_at"],
    }


def _maybe_fail() -> None:
    if random.random() < _fail_rate:
        raise HTTPException(503, "服务暂时不可用（模拟故障，前端会回滚）")


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/posts")
async def get_posts(
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    return {"posts": [_post_view(p, current.id) for p in _posts]}


@router.post("/posts/{post_id}/like")
async def toggle_like(
    post_id: int = Path(ge=0, lt=10),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    _maybe_fail()
    post = _posts[post_id]
    uid = current.id
    if uid in post["liked_by"]:
        post["liked_by"].discard(uid)
        post["likes"] -= 1
        action = "unliked"
    else:
        post["liked_by"].add(uid)
        post["likes"] += 1
        action = "liked"
    return {"action": action, "likes": post["likes"], "liked": uid in post["liked_by"]}


@router.post("/posts/{post_id}/collect")
async def toggle_collect(
    post_id: int = Path(ge=0, lt=10),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    _maybe_fail()
    post = _posts[post_id]
    uid = current.id
    if uid in post["collected_by"]:
        post["collected_by"].discard(uid)
        post["collects"] -= 1
        action = "uncollected"
    else:
        post["collected_by"].add(uid)
        post["collects"] += 1
        action = "collected"
    return {"action": action, "collects": post["collects"], "collected": uid in post["collected_by"]}


@router.post("/simulate-fail")
async def set_fail_rate(
    payload: FailRateIn,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    global _fail_rate
    _fail_rate = max(0.0, min(1.0, payload.rate))
    return {"fail_rate": _fail_rate, "message": f"失败率已设置为 {_fail_rate*100:.0f}%"}


@router.get("/failure-rate")
async def get_failure_rate(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {"fail_rate": _fail_rate}
