"""
地理位置服务演示（Redis GEO）。

接口：
- POST /api/geo/checkin          用户签到（上报位置）
- GET  /api/geo/nearby           附近的人（指定中心+半径）
- GET  /api/geo/distance         两人之间的距离
- GET  /api/geo/members          所有已签到成员
- POST /api/geo/reset            清空演示数据

技术要点：
- Redis GEO 底层用 Sorted Set，score = GeoHash 编码的 52-bit 整数
- GEOADD：O(log N) 插入
- GEORADIUS / GEORADIUSBYMEMBER：O(N+log N) 范围查询
- GeoHash 将二维坐标编码为一维字符串，前缀相同的点地理上相邻
- 精度：52-bit 精度 ~0.6mm，实际使用 Base32 字符串 12 位 ~3.7mm

演示数据：北京主要地标预置位置
"""
from __future__ import annotations

import math
import random
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/geo", tags=["geo"])

GEO_KEY = "geo:users"

# 北京地标预置数据（经度, 纬度, 名称）
LANDMARKS = [
    (116.3912, 39.9075, "天安门"),
    (116.3975, 39.9163, "故宫"),
    (116.4551, 39.9223, "三里屯"),
    (116.4815, 39.9887, "望京"),
    (116.3073, 39.9754, "颐和园"),
    (116.3912, 39.8827, "天坛"),
    (116.4677, 40.0060, "奥林匹克公园"),
    (116.3085, 39.8878, "卢沟桥"),
    (116.5110, 39.9074, "通州"),
    (116.2416, 39.9315, "西山"),
]


async def _seed_landmarks(redis) -> None:
    """预置地标位置（若已存在则跳过）。"""
    if await redis.exists(GEO_KEY):
        return
    for lng, lat, name in LANDMARKS:
        await redis.geoadd(GEO_KEY, [lng, lat, name])


class CheckinIn(BaseModel):
    name: str
    longitude: float   # 经度 -180~180
    latitude: float    # 纬度 -90~90


@router.post("/checkin")
async def checkin(
    payload: CheckinIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """用户上报当前位置（GEOADD）。"""
    if not (-180 <= payload.longitude <= 180) or not (-90 <= payload.latitude <= 90):
        from fastapi import HTTPException
        raise HTTPException(400, "经纬度超出范围")

    redis = get_redis()
    await _seed_landmarks(redis)
    await redis.geoadd(GEO_KEY, [payload.longitude, payload.latitude, payload.name])

    return {
        "name": payload.name,
        "longitude": payload.longitude,
        "latitude": payload.latitude,
        "message": "位置已更新",
    }


@router.get("/nearby")
async def nearby(
    longitude: float = Query(..., description="中心点经度"),
    latitude: float = Query(..., description="中心点纬度"),
    radius: float = Query(5.0, description="搜索半径（公里）", ge=0.1, le=100),
    limit: int = Query(10, ge=1, le=50),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """搜索附近的人/地点（GEORADIUS）。"""
    redis = get_redis()
    await _seed_landmarks(redis)

    results = await redis.georadius(
        GEO_KEY, longitude, latitude,
        radius, unit="km",
        withcoord=True, withdist=True,
        count=limit, sort="ASC",
    )

    members = []
    for item in results:
        name, dist, (lng, lat) = item
        members.append({
            "name": name,
            "distance_km": round(float(dist), 3),
            "longitude": round(float(lng), 6),
            "latitude": round(float(lat), 6),
        })

    return {
        "center": {"longitude": longitude, "latitude": latitude},
        "radius_km": radius,
        "results": members,
        "count": len(members),
    }


@router.get("/distance")
async def distance(
    member1: str = Query(...),
    member2: str = Query(...),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """计算两个成员之间的距离（GEODIST）。"""
    redis = get_redis()
    await _seed_landmarks(redis)

    dist_km = await redis.geodist(GEO_KEY, member1, member2, unit="km")
    dist_m = await redis.geodist(GEO_KEY, member1, member2, unit="m")

    if dist_km is None:
        from fastapi import HTTPException
        raise HTTPException(404, f"成员 '{member1}' 或 '{member2}' 不存在")

    return {
        "member1": member1,
        "member2": member2,
        "distance_km": round(float(dist_km), 3),
        "distance_m": round(float(dist_m), 1),
    }


@router.get("/members")
async def list_members(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """列出所有已签到成员及其位置。"""
    redis = get_redis()
    await _seed_landmarks(redis)

    names = await redis.zrange(GEO_KEY, 0, -1)
    members = []
    for name in names:
        pos = await redis.geopos(GEO_KEY, name)
        if pos and pos[0]:
            lng, lat = pos[0]
            members.append({
                "name": name,
                "longitude": round(float(lng), 6),
                "latitude": round(float(lat), 6),
            })

    return {"members": members, "total": len(members)}


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    await redis.delete(GEO_KEY)
    return {"message": "已清空，地标将在下次请求时重新预置"}
