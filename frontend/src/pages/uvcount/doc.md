# 实时 UV/PV 统计

## 1. 核心问题

统计网站的 UV（独立访客数），难点在于：

- **去重**：同一用户多次访问只算 1 UV
- **大规模**：日活 1000 万时，精确 Set 存储 uid 需要 ~40MB/天
- **时效性**：要统计近 1 小时的 UV，不是全天

## 2. HyperLogLog —— 统计 UV

```python
# 用户访问时：
await redis.pfadd("uv:2026-05-18", user_id)

# 查询今日 UV：
uv = await redis.pfcount("uv:2026-05-18")  # 返回估算值，误差 ±0.81%
```

**HLL 原理**：对 user_id 取 hash，观察前导 0 的最大数量 k。根据概率论，当 max_k = m 时，集合大小约为 2^m。精细化后误差降到 0.81%。

**内存**：Redis HLL 固定 12KB（稀疏时更小），无论集合多大。

**对比**：

| 方案 | 内存 | 精度 |
|---|---|---|
| Redis Set (SADD) | O(N) | 精确 |
| **HyperLogLog** | 12KB 固定 | 误差 0.81% |
| Bitmap | N/8 字节 | 精确（uid 连续） |

## 3. 滑动窗口 PV

```python
now_ms = int(time.time() * 1000)
window = 3600 * 1000  # 1 小时

# 每次 PV
await redis.zadd("pv:slide", {event_id: now_ms})

# 查近 1 小时 PV
await redis.zremrangebyscore("pv:slide", 0, now_ms - window)  # 清理过期
count = await redis.zcount("pv:slide", now_ms - window, now_ms)
```

## 4. 精确 PV vs 估算 UV

| 指标 | 工具 | 精度 |
|---|---|---|
| PV | Redis INCR | 精确 |
| 今日 UV | HyperLogLog | ±0.81% |
| 活跃用户（7日） | PFMERGE 多天 HLL | ±0.81% |
| 实时在线 | Redis Sorted Set | 精确 |

## 5. 面试追问

**Q: 为什么 HyperLogLog 只需要 12KB？**  
A: 不存储原始数据，只记录 hash 结果的统计特征（最长前导 0 长度）。Redis 用 16384 个 6-bit 桶，16384×6bit = 12KB。

**Q: 如何统计某段时间内的 UV（不是全天）？**  
A: 每小时建一个 HLL：`uv:2026-05-18:14`，用 PFMERGE 合并多小时的 HLL 即可。

**Q: Bitmap 和 HyperLogLog 什么时候选哪个？**  
A: 用户 ID 是连续整数（如 1~10000000）时用 Bitmap（每个 bit 代表一个用户），精确且省内存。用户 ID 不连续（UUID、手机号）时用 HLL，省内存但不精确。
