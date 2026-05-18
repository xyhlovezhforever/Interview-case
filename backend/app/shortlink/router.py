"""
短链接系统演示。

接口：
- POST /api/shortlink/shorten        生成短链（支持自定义 slug + TTL）
- GET  /api/shortlink/r/{slug}       访问短链（302 重定向）
- GET  /api/shortlink/info/{slug}    查询短链元数据 + 访问统计
- GET  /api/shortlink/list           当前所有短链列表
- DELETE /api/shortlink/{slug}       删除短链

设计要点：
- slug 生成：murmur hash → base62 编码（7 位），冲突则追加随机字符
- 存储：Redis HASH（slug → json），同时 ZADD 到排行（按访问次数）
- 访问统计：每次重定向 HINCRBY clicks +1
- 支持 TTL：setex 设置过期，None 表示永不过期
- 生产扩展：布隆过滤器防穿透、分布式 ID 生成、MySQL 持久化
"""
from __future__ import annotations

import hashlib
import json
import random
import string
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, HttpUrl

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/shortlink", tags=["shortlink"])

BASE62 = string.digits + string.ascii_letters  # 0-9 + a-z + A-Z = 62 chars
SLUG_LEN = 6
HASH_KEY = "sl:links"        # Redis HASH: slug → json
CLICKS_KEY = "sl:clicks"     # Redis ZSET: slug → click_count（排行榜）


# ─── slug 生成 ────────────────────────────────────────────────────────────────

def _to_base62(n: int, length: int = SLUG_LEN) -> str:
    result = []
    while n > 0:
        result.append(BASE62[n % 62])
        n //= 62
    s = "".join(reversed(result)).zfill(length)
    return s[-length:]  # 截取最后 length 位


def _gen_slug(url: str) -> str:
    """MurmurHash 风格：对 URL 取 MD5，转 base62，取前 6 位。"""
    h = int(hashlib.md5((url + str(time.time_ns())).encode()).hexdigest(), 16)
    return _to_base62(h % (62 ** SLUG_LEN))


# ─── Schemas ─────────────────────────────────────────────────────────────────

class ShortenIn(BaseModel):
    url: str
    custom_slug: str | None = None
    ttl_seconds: int | None = None  # None = 永不过期


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.post("/shorten")
async def shorten(
    payload: ShortenIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    redis = get_redis()

    slug = (payload.custom_slug or "").strip()
    if slug:
        # 自定义 slug：检查重复
        if len(slug) < 3 or len(slug) > 20:
            raise HTTPException(400, "自定义 slug 长度须 3~20 位")
        if await redis.hexists(HASH_KEY, slug):
            raise HTTPException(409, f"slug '{slug}' 已被占用")
    else:
        # 自动生成，冲突重试
        for _ in range(5):
            slug = _gen_slug(payload.url)
            if not await redis.hexists(HASH_KEY, slug):
                break
        else:
            raise HTTPException(500, "slug 生成冲突，请重试")

    data = {
        "url": payload.url,
        "slug": slug,
        "clicks": 0,
        "created_at": time.time(),
        "ttl_seconds": payload.ttl_seconds,
        "user_id": current.id,
    }
    await redis.hset(HASH_KEY, slug, json.dumps(data))
    await redis.zadd(CLICKS_KEY, {slug: 0})

    if payload.ttl_seconds:
        # 用独立 key 实现 TTL（HASH field 不支持单独 TTL）
        await redis.setex(f"sl:ttl:{slug}", payload.ttl_seconds, "1")

    return {"slug": slug, "short_url": f"/api/shortlink/r/{slug}", **data}


@router.get("/r/{slug}")
async def redirect(slug: str = Path(min_length=1, max_length=20)) -> RedirectResponse:
    """短链重定向（302），同时统计点击。"""
    redis = get_redis()

    # 检查是否过期
    if await redis.exists(f"sl:ttl:{slug}") == 0:
        # 可能没有设置 TTL（永不过期），不报错；有设置但已过期则报错
        raw = await redis.hget(HASH_KEY, slug)
        if raw:
            d = json.loads(raw)
            if d.get("ttl_seconds"):  # 设置过 TTL 但 key 不存在 = 已过期
                raise HTTPException(410, f"短链 {slug} 已过期")

    raw = await redis.hget(HASH_KEY, slug)
    if not raw:
        raise HTTPException(404, f"短链 {slug} 不存在")

    data = json.loads(raw)
    # 原子递增点击数
    data["clicks"] += 1
    await redis.hset(HASH_KEY, slug, json.dumps(data))
    await redis.zincrby(CLICKS_KEY, 1, slug)

    return RedirectResponse(url=data["url"], status_code=302)


@router.get("/info/{slug}")
async def get_info(
    slug: str = Path(min_length=1, max_length=20),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    raw = await redis.hget(HASH_KEY, slug)
    if not raw:
        raise HTTPException(404, f"短链 {slug} 不存在")
    data = json.loads(raw)
    ttl_remain = await redis.ttl(f"sl:ttl:{slug}")
    data["ttl_remain"] = ttl_remain if data.get("ttl_seconds") else None
    return data


@router.get("/list")
async def list_links(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    all_raw = await redis.hgetall(HASH_KEY)
    links = []
    for slug, raw in all_raw.items():
        d = json.loads(raw)
        ttl_remain = await redis.ttl(f"sl:ttl:{slug}")
        d["ttl_remain"] = ttl_remain if d.get("ttl_seconds") else None
        links.append(d)
    links.sort(key=lambda x: x["clicks"], reverse=True)
    return {"links": links, "total": len(links)}


@router.delete("/{slug}")
async def delete_link(
    slug: str = Path(min_length=1, max_length=20),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    deleted = await redis.hdel(HASH_KEY, slug)
    await redis.zrem(CLICKS_KEY, slug)
    await redis.delete(f"sl:ttl:{slug}")
    if not deleted:
        raise HTTPException(404, f"短链 {slug} 不存在")
    return {"message": f"短链 {slug} 已删除"}
