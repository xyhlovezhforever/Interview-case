"""
骨架屏 + 懒加载图片演示 API。

接口：
- GET /api/skeleton/feed          分页内容流（模拟慢加载，演示骨架屏效果）
- GET /api/skeleton/image/{id}    单张图片信息（模拟图片懒加载元数据）

特点：
- 支持 delay_ms 参数模拟慢网络，让骨架屏效果明显
- 每条 feed 包含图片 URL（使用 picsum.photos 随机图，演示懒加载）
- 返回图片的宽高比（aspect ratio），供前端计算占位高度，防 CLS
"""
from __future__ import annotations

import asyncio
import random
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/skeleton", tags=["skeleton"])

_TITLES = [
    "深入理解 Redis 持久化：RDB vs AOF 详解",
    "React 18 并发特性实战指南",
    "Kubernetes 从入门到生产实践",
    "分布式系统一致性：CAP 理论与 BASE 模型",
    "微服务拆分：何时拆、如何拆、拆多细",
    "前端性能优化：Core Web Vitals 全解析",
    "MySQL InnoDB 锁机制深度剖析",
    "大模型应用开发：RAG 架构实战",
    "TypeScript 类型体操：从入门到黑魔法",
    "系统设计面试：如何设计一个 10 亿用户的系统",
    "Go 并发模式：goroutine、channel、sync",
    "数据库分库分表：ShardingSphere 实战",
    "前端工程化：Monorepo 最佳实践",
    "Service Mesh：Istio 流量管理详解",
    "Rust 所有权系统：从入门到真香",
]

_AUTHORS = ["张工", "李师", "王先", "陈程", "赵云", "刘敏", "孙浩", "周杰"]
_TAGS = ["Redis", "React", "K8s", "分布式", "微服务", "性能", "MySQL", "AI", "TypeScript", "Go"]

# 图片尺寸（宽, 高）—— 不同比例模拟真实场景
_SIZES = [(800, 400), (800, 600), (800, 450), (400, 400), (800, 300)]

TOTAL = 60


def _item(idx: int) -> dict:
    seed = idx * 2654435761 & 0xFFFFFFFF
    title = _TITLES[seed % len(_TITLES)]
    author = _AUTHORS[(seed >> 4) % len(_AUTHORS)]
    tags = [_TAGS[(seed >> i) % len(_TAGS)] for i in range(8, 16, 4)]
    w, h = _SIZES[(seed >> 8) % len(_SIZES)]
    # 使用 picsum.photos 作为演示图片源（真实图片，支持懒加载演示）
    img_url = f"https://picsum.photos/seed/{idx + 100}/{w}/{h}"
    return {
        "id": idx,
        "title": title,
        "author": author,
        "tags": list(set(tags)),
        "read_time": 3 + (seed % 12),
        "likes": (seed >> 12) % 500,
        "img_url": img_url,
        "img_width": w,
        "img_height": h,
        "aspect_ratio": round(h / w, 4),  # 供前端计算占位高度（防止 CLS）
        "created_at": f"2026-{(seed % 12) + 1:02d}-{(seed % 28) + 1:02d}",
    }


@router.get("/feed")
async def get_feed(
    page: int = Query(1, ge=1),
    page_size: int = Query(6, ge=1, le=20),
    delay_ms: int = Query(0, ge=0, le=3000, description="模拟网络延迟（毫秒）"),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """获取内容流，支持 delay_ms 模拟慢网络。"""
    if delay_ms > 0:
        await asyncio.sleep(delay_ms / 1000)

    start = (page - 1) * page_size
    end = min(start + page_size, TOTAL)
    items = [_item(i) for i in range(start, end)]

    return {
        "page": page,
        "page_size": page_size,
        "total": TOTAL,
        "has_more": end < TOTAL,
        "items": items,
        "delay_ms": delay_ms,
    }
