# 地理位置服务（Redis GEO）

## 1. Redis GEO 底层原理

Redis GEO 命令基于 **Sorted Set**，将二维坐标（经纬度）编码为一维的 GeoHash 整数作为 score。

```
GEOADD key lng lat member
  → 内部：ZADD key geohash_score member
  → geohash_score = 52-bit Peano 空间填充曲线编码
```

精度：52-bit 整数对应约 0.6mm 误差，完全满足 LBS 场景。

## 2. GeoHash 编码原理

将经纬度区间反复二分，用 0/1 编码位置：

```
经度 [-180, 180] 二分：左半=0，右半=1
纬度 [-90, 90]   二分：下半=0，上半=1

交替编码经度位和纬度位，得到 Z-order（Morton）曲线上的点
```

**关键性质**：GeoHash 前缀相同的两个字符串，地理上一定相邻。这使得范围查询可以转化为字符串前缀查询。

## 3. GEORADIUS 实现

```
1. 将中心点 (lng, lat) 编码为 GeoHash
2. 计算覆盖该半径的最小 GeoHash 格子集合
3. 对每个格子做 ZRANGEBYSCORE 范围查询
4. 精确计算每个候选点到中心的 Haversine 距离，过滤超出范围的点
5. 按距离排序返回
```

时间复杂度：O(N + log N)，N = 候选点数量。

## 4. Haversine 公式（球面距离）

```python
def haversine(lng1, lat1, lng2, lat2) -> float:
    R = 6371  # 地球半径 km
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (math.sin(dlat/2)**2
         + math.cos(math.radians(lat1))
         * math.cos(math.radians(lat2))
         * math.sin(dlng/2)**2)
    return R * 2 * math.asin(math.sqrt(a))
```

## 5. 生产扩展方案

| 场景 | 方案 |
|---|---|
| 附近的人（圆形范围） | Redis GEORADIUS，O(log N) |
| 多边形范围（地图围栏） | PostGIS ST_Within，或 ElasticSearch geo_polygon |
| 热点地图（密度分析） | H3（Uber 六边形索引）|
| 轨迹存储 | TimescaleDB + PostGIS，或 Redis TSDB |
| 百亿级坐标 | TiDB + TiKV，或分片 Redis Cluster |

## 6. 面试追问

**Q: Redis GEO 的精度是多少？**  
A: 52-bit 整数精度约 0.6mm。Base32 编码成字符串是 11 位，约 2.4mm。实际场景（附近 1km 内排序）完全够用。

**Q: GEO 数据量很大时如何分片？**  
A: 按城市分 key（`geo:users:beijing`），或按 GeoHash 网格分 key（`geo:users:{geohash_prefix}`），均匀分布到 Redis 集群。

**Q: 如何实现"同一城市的用户相互可见"？**  
A: 注册/上线时解析坐标所在城市，写入 `geo:{city_id}` 的 key，查询时只搜索同城市的 key。
