"""
搜索自动补全演示。

技术点：
- 后端维护一个 Trie（前缀树）+ 倒排频次
- GET /api/search/suggest?q=xxx&limit=10   前缀搜索，返回带高亮的建议列表
- POST /api/search/record                  记录一次用户选词（频次+1）
- GET  /api/search/hot                     热词 Top-20（按频次倒序）
- POST /api/search/reset                   重置词库（演示用）

设计要点：
- Trie 存内存，生产可用 Redis ZRANGEBYLEX 实现 O(log N + M) 搜索
- 频次存 Redis ZSET，支持热词排行
- 返回高亮：把匹配前缀包在 <mark> 标签中（前端 dangerouslySetInnerHTML 渲染）
"""
from __future__ import annotations

import re
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/search", tags=["search"])

# ─── Trie ────────────────────────────────────────────────────────────────────

class _TrieNode:
    __slots__ = ("children", "words")

    def __init__(self) -> None:
        self.children: dict[str, _TrieNode] = {}
        self.words: list[str] = []  # 末尾节点存储完整词


class Trie:
    def __init__(self) -> None:
        self.root = _TrieNode()

    def insert(self, word: str) -> None:
        node = self.root
        word_lower = word.lower()
        for ch in word_lower:
            node = node.children.setdefault(ch, _TrieNode())
        if word not in node.words:
            node.words.append(word)

    def search_prefix(self, prefix: str, limit: int = 10) -> list[str]:
        """返回所有以 prefix 开头的词（最多 limit 个）。"""
        node = self.root
        for ch in prefix.lower():
            if ch not in node.children:
                return []
            node = node.children[ch]
        # BFS 收集叶子词
        results: list[str] = []
        queue = [node]
        while queue and len(results) < limit:
            cur = queue.pop(0)
            results.extend(cur.words[:limit - len(results)])
            queue.extend(cur.children.values())
        return results[:limit]


# ─── 全局词库（启动时预热） ─────────────────────────────────────────────────────

_SEED_WORDS = [
    # 技术词汇
    "Redis 缓存穿透", "Redis 缓存击穿", "Redis 缓存雪崩",
    "Redis Cluster 分片", "Redis Sentinel 高可用",
    "Kafka 消息队列", "Kafka 消费者组", "Kafka 分区策略",
    "MySQL 索引优化", "MySQL 慢查询", "MySQL 分库分表",
    "React Hooks 原理", "React 虚拟 DOM", "React 并发模式",
    "Vue 响应式原理", "Vue 3 Composition API",
    "WebSocket 心跳", "WebSocket 断线重连",
    "JWT 双 Token", "JWT 无状态鉴权",
    "RBAC 权限模型", "RBAC 细粒度控制",
    "微服务架构", "微服务熔断降级", "微服务服务发现",
    "分布式锁 Redis", "分布式事务 2PC", "分布式事务 Saga",
    "限流令牌桶", "限流滑动窗口", "限流固定窗口",
    "秒杀系统设计", "秒杀库存防超卖",
    "Elasticsearch 全文检索", "Elasticsearch 分词器",
    "Docker 容器化", "Kubernetes 编排",
    "CDN 静态加速", "CDN 缓存策略",
    "HTTP/2 多路复用", "HTTPS TLS 握手",
    "WebRTC 音视频", "WebRTC ICE 打洞",
    "低代码平台", "低代码 Schema 驱动",
    "数据大屏可视化", "ECharts 图表",
    "前端水印防截图", "前端盲水印 LSB",
    "Canvas 像素操作", "Canvas 2D 绘图",
    "Yjs CRDT 协同", "协同编辑 OT",
    "Service Worker 离线", "PWA 渐进式应用",
    "虚拟列表滚动", "虚拟列表百万行",
    "防抖 debounce", "节流 throttle",
    "懒加载图片", "懒加载组件",
    "Tree Shaking", "Code Splitting",
    "SSE 服务端推送", "Server Sent Events",
    "GraphQL 查询", "REST API 设计",
    "OpenAPI Swagger", "FastAPI 自动文档",
    "Python asyncio", "Python 协程",
    "TypeScript 泛型", "TypeScript 类型体操",
]


def _build_trie() -> Trie:
    t = Trie()
    for w in _SEED_WORDS:
        t.insert(w)
    return t


_trie = _build_trie()

HOT_KEY = "search:hot"


def _highlight(word: str, prefix: str) -> str:
    """把 word 中匹配 prefix 的部分包上 <mark>。"""
    if not prefix:
        return word
    pattern = re.compile(re.escape(prefix), re.IGNORECASE)
    return pattern.sub(lambda m: f"<mark>{m.group()}</mark>", word, count=1)


# ─── Schemas ─────────────────────────────────────────────────────────────────

class RecordIn(BaseModel):
    word: str


class SuggestItem(BaseModel):
    word: str
    highlight: str
    score: float  # 频次得分，前端可用来排序


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/suggest")
async def suggest(
    q: str = Query("", max_length=64),
    limit: int = Query(10, ge=1, le=30),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """前缀搜索：返回建议词列表（含高亮 HTML）。"""
    q = q.strip()
    if not q:
        # 空查询返回热词
        redis = get_redis()
        hot = await redis.zrevrange(HOT_KEY, 0, limit - 1, withscores=True)
        items = [
            {"word": w, "highlight": w, "score": s}
            for w, s in hot
        ]
        return {"q": q, "items": items, "source": "hot"}

    words = _trie.search_prefix(q, limit * 2)
    if not words:
        return {"q": q, "items": [], "source": "trie"}

    redis = get_redis()
    # 批量拿频次
    scores_raw = await redis.zmgetscores(HOT_KEY, words) if hasattr(redis, "zmgetscores") else []

    # fallback: 逐个取
    score_map: dict[str, float] = {}
    for w in words:
        s = await redis.zscore(HOT_KEY, w)
        score_map[w] = float(s) if s is not None else 0.0

    # 按频次+原始顺序排序
    words_sorted = sorted(words, key=lambda w: score_map.get(w, 0), reverse=True)[:limit]

    items = [
        {"word": w, "highlight": _highlight(w, q), "score": score_map.get(w, 0)}
        for w in words_sorted
    ]
    return {"q": q, "items": items, "source": "trie"}


@router.post("/record")
async def record_search(
    payload: RecordIn,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """记录用户选词，热词频次 +1。"""
    word = payload.word.strip()
    if not word:
        return {"ok": False}
    redis = get_redis()
    await redis.zincrby(HOT_KEY, 1, word)
    # 动态插入 Trie（如果是新词）
    _trie.insert(word)
    return {"ok": True, "word": word}


@router.get("/hot")
async def hot_words(
    limit: int = Query(20, ge=1, le=50),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """热词 Top-N（按频次倒序）。"""
    redis = get_redis()
    raw = await redis.zrevrange(HOT_KEY, 0, limit - 1, withscores=True)
    items = [{"word": w, "score": int(s)} for w, s in raw]
    return {"items": items, "total": len(items)}


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """重置热词计数（演示用）。"""
    redis = get_redis()
    await redis.delete(HOT_KEY)
    return {"message": "热词计数已清空"}
