"""数据大屏 SSE 数据源 (Server-Sent Events)。"""
import asyncio
import json
import random
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from jose import JWTError

from app.auth.service import decode_token

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


REGIONS = ["华东", "华北", "华南", "西南", "东北", "西北"]
PRODUCTS = ["iPhone", "MacBook", "iPad", "AirPods", "Watch", "HomePod"]


def _mock_tick() -> dict:
    """生成一个 mock 数据点。"""
    return {
        "ts": datetime.utcnow().isoformat(),
        "orders_per_min": random.randint(800, 1500),
        "gmv": round(random.uniform(80, 200), 2),
        "online_users": random.randint(12000, 18000),
        "conversion_rate": round(random.uniform(2.5, 4.5), 2),
        "by_region": [{"name": r, "value": random.randint(100, 500)} for r in REGIONS],
        "top_products": [
            {"name": p, "value": random.randint(50, 300)}
            for p in random.sample(PRODUCTS, k=len(PRODUCTS))
        ],
        "funnel": [
            {"name": "访问", "value": random.randint(8000, 12000)},
            {"name": "加购", "value": random.randint(2000, 4000)},
            {"name": "下单", "value": random.randint(800, 1500)},
            {"name": "支付", "value": random.randint(600, 1200)},
        ],
        "trend": [
            {"ts": f"{h:02d}:00", "value": random.randint(500, 1500)} for h in range(0, 24)
        ],
    }


async def _event_stream(token: str):
    """SSE: 每秒推一次数据。"""
    try:
        decode_token(token)
    except (JWTError, KeyError, ValueError):
        yield f"event: error\ndata: {json.dumps({'detail': 'invalid token'})}\n\n"
        return

    try:
        while True:
            data = _mock_tick()
            yield f"data: {json.dumps(data)}\n\n"
            await asyncio.sleep(1)
    except asyncio.CancelledError:
        return


@router.get("/stream")
async def stream(token: str = Query(...)) -> StreamingResponse:
    return StreamingResponse(
        _event_stream(token),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",  # nginx 不要缓冲
        },
    )


@router.get("/snapshot")
async def snapshot() -> dict:
    """非流式接口,首屏渲染先用这个。"""
    return _mock_tick()
