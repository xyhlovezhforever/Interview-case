"""
Leaflet 地图演示 API。

接口：
- GET /api/leafletmap/markers        城市标记点数据
- GET /api/leafletmap/geojson        GeoJSON 区域边界（简化版省级）
- GET /api/leafletmap/heatmap        热力图数据点（模拟人口密度）
- GET /api/leafletmap/track          轨迹数据（模拟车辆行驶路径）
- GET /api/leafletmap/clusters       聚合标记点（大量 POI）

所有数据均为北京/中国范围内的演示数据。
"""
from __future__ import annotations

import math
import random
from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/leafletmap", tags=["leafletmap"])

# ─── 城市标记数据 ──────────────────────────────────────────────────────────────

CITIES = [
    {"name": "北京",   "lat": 39.9042, "lng": 116.4074, "pop": 2154, "type": "直辖市"},
    {"name": "上海",   "lat": 31.2304, "lng": 121.4737, "pop": 2424, "type": "直辖市"},
    {"name": "广州",   "lat": 23.1291, "lng": 113.2644, "pop": 1867, "type": "省会"},
    {"name": "深圳",   "lat": 22.5431, "lng": 114.0579, "pop": 1756, "type": "计划单列市"},
    {"name": "成都",   "lat": 30.5728, "lng": 104.0668, "pop": 2094, "type": "省会"},
    {"name": "重庆",   "lat": 29.5630, "lng": 106.5516, "pop": 3212, "type": "直辖市"},
    {"name": "杭州",   "lat": 30.2741, "lng": 120.1551, "pop": 1220, "type": "省会"},
    {"name": "武汉",   "lat": 30.5928, "lng": 114.3055, "pop": 1232, "type": "省会"},
    {"name": "西安",   "lat": 34.3416, "lng": 108.9398, "pop": 1295, "type": "省会"},
    {"name": "南京",   "lat": 32.0603, "lng": 118.7969, "pop": 931,  "type": "省会"},
    {"name": "天津",   "lat": 39.0842, "lng": 117.2009, "pop": 1387, "type": "直辖市"},
    {"name": "苏州",   "lat": 31.2989, "lng": 120.5853, "pop": 1075, "type": "地级市"},
    {"name": "长沙",   "lat": 28.2282, "lng": 112.9388, "pop": 839,  "type": "省会"},
    {"name": "郑州",   "lat": 34.7466, "lng": 113.6253, "pop": 1260, "type": "省会"},
    {"name": "沈阳",   "lat": 41.8057, "lng": 123.4315, "pop": 829,  "type": "省会"},
]


@router.get("/markers")
async def get_markers(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {"markers": CITIES, "total": len(CITIES)}


# ─── 热力图数据 ────────────────────────────────────────────────────────────────

def _gen_heatmap_points(center_lat: float, center_lng: float,
                        count: int, radius: float) -> list[dict]:
    """在中心点周围生成高斯分布的热力点。"""
    points = []
    for _ in range(count):
        # 高斯分布
        r = random.gauss(0, radius)
        angle = random.uniform(0, 2 * math.pi)
        dlat = r * math.cos(angle) / 111.0
        dlng = r * math.sin(angle) / (111.0 * math.cos(math.radians(center_lat)))
        intensity = max(0.1, 1.0 - abs(r) / radius)
        points.append({
            "lat": round(center_lat + dlat, 5),
            "lng": round(center_lng + dlng, 5),
            "intensity": round(intensity, 3),
        })
    return points


@router.get("/heatmap")
async def get_heatmap(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """返回多个热力聚集区（模拟人口/活跃度密度）。"""
    random.seed(42)
    points = []
    # 主要城市附近产生热力聚集
    hot_spots = [
        (39.9042, 116.4074, 120),  # 北京
        (31.2304, 121.4737, 100),  # 上海
        (23.1291, 113.2644, 80),   # 广州
        (22.5431, 114.0579, 90),   # 深圳
        (30.5728, 104.0668, 70),   # 成都
    ]
    for lat, lng, n in hot_spots:
        points.extend(_gen_heatmap_points(lat, lng, n, 0.8))
    return {"points": points, "total": len(points)}


# ─── 轨迹数据 ──────────────────────────────────────────────────────────────────

def _gen_track(start_lat: float, start_lng: float,
               steps: int = 50) -> list[dict]:
    """生成平滑的随机轨迹（模拟车辆/骑行路径）。"""
    random.seed(1234)
    lat, lng = start_lat, start_lng
    track = [{"lat": lat, "lng": lng, "speed": 0, "ts": 0}]
    for i in range(1, steps):
        dlat = random.gauss(0, 0.003)
        dlng = random.gauss(0.002, 0.002)  # 大致向东行驶
        lat = round(lat + dlat, 6)
        lng = round(lng + dlng, 6)
        speed = round(random.uniform(20, 80), 1)  # km/h
        track.append({"lat": lat, "lng": lng, "speed": speed, "ts": i * 30})
    return track


@router.get("/track")
async def get_track(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """返回模拟车辆行驶轨迹（北京出发，向东行驶）。"""
    track = _gen_track(39.9042, 116.3912, steps=60)
    return {
        "track": track,
        "total_points": len(track),
        "duration_seconds": len(track) * 30,
        "start": track[0],
        "end": track[-1],
    }


# ─── 聚合标记（大量 POI） ─────────────────────────────────────────────────────

@router.get("/clusters")
async def get_clusters(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """返回 200 个 POI 点（模拟商家/设施位置），供前端聚合展示。"""
    random.seed(99)
    categories = ["餐厅", "酒店", "商场", "医院", "学校", "公园", "地铁站", "停车场"]
    pois = []
    # 在主要城市附近散布 POI
    centers = [(39.9042, 116.4074), (31.2304, 121.4737), (30.5728, 104.0668)]
    for center_lat, center_lng in centers:
        for _ in range(67):
            lat = center_lat + random.gauss(0, 0.15)
            lng = center_lng + random.gauss(0, 0.2)
            pois.append({
                "lat": round(lat, 5),
                "lng": round(lng, 5),
                "name": f"{random.choice(categories)}{random.randint(1, 999):03d}",
                "category": random.choice(categories),
                "rating": round(random.uniform(3.0, 5.0), 1),
            })
    return {"pois": pois, "total": len(pois)}
