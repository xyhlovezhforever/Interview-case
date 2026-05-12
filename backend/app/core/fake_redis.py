"""
fakeredis 异步单例。

讲解要点:
- 生产环境替换为 `redis.asyncio.Redis(host=..., port=...)` 即可,接口一致
- fakeredis 支持 Pub/Sub / Streams / Lua,可完整演示分布式语义
- 为面试 Demo 选 fakeredis 是为了「clone 即跑」,而不是因为功能不够
"""
from __future__ import annotations

import fakeredis.aioredis as fakeredis_async

_client: fakeredis_async.FakeRedis | None = None


def get_redis() -> fakeredis_async.FakeRedis:
    global _client
    if _client is None:
        _client = fakeredis_async.FakeRedis(decode_responses=True)
    return _client


async def close_redis() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None
