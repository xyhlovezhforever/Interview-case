# 短链接系统

## 1. 系统设计要求

- 每秒生成 10 万个短链（写）
- 每秒处理 1 亿次重定向（读）
- 短链唯一、不可预测、可自定义
- 支持 TTL 过期、访问统计

## 2. slug 生成方案对比

| 方案 | 优点 | 缺点 |
|---|---|---|
| **自增 ID + base62**（推荐） | 全局唯一、无冲突 | 可预测（竞争者能枚举） |
| **MD5 + base62 取前 N 位** | 随机、不可预测 | 有碰撞概率，需重试 |
| **雪花算法 + base62** | 分布式唯一、有时序 | 需分布式 ID 服务 |
| **自定义 slug** | 用户友好 | 需检查唯一性 |

### base62 编码

```python
BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

def to_base62(n: int, length: int = 6) -> str:
    result = []
    while n > 0:
        result.append(BASE62[n % 62])
        n //= 62
    return "".join(reversed(result)).zfill(length)[-length:]
```

62⁶ = 56,800,235,584 ≈ 568 亿个可能值，足够用。

## 3. 存储设计

```
Redis HASH:  sl:links  → {slug: json_data}
Redis ZSET:  sl:clicks → {slug: click_count}  # 热榜
Redis STRING: sl:ttl:{slug} → "1" EX ttl_seconds  # TTL 标记
```

生产中加 MySQL：
```sql
CREATE TABLE short_links (
  slug    VARCHAR(20) PRIMARY KEY,
  url     TEXT NOT NULL,
  clicks  BIGINT DEFAULT 0,
  user_id INT,
  expired_at DATETIME,
  created_at DATETIME
);
```

Redis 做缓存（读多写少，TTL 和 DB 同步）。

## 4. 重定向：301 vs 302

| | 301 永久重定向 | 302 临时重定向 |
|---|---|---|
| 浏览器行为 | 缓存，下次不请求短链服务 | 每次都请求短链服务 |
| 点击统计 | ❌ 无法统计（浏览器不发请求） | ✅ 每次都能统计 |
| 性能 | 更好（少一次 RTT） | 稍差 |
| **选择** | 不需要统计时 | **需要统计时用 302** |

## 5. 防穿透：布隆过滤器

大量请求不存在的 slug 会穿透 Redis 直接打 DB：

```python
from pybloom_live import BloomFilter
bloom = BloomFilter(capacity=1_000_000, error_rate=0.001)

# 生成短链时加入布隆
bloom.add(slug)

# 重定向时先查布隆
if slug not in bloom:
    raise 404  # 一定不存在，直接返回
```

## 6. 面试追问

**Q: 如何保证 slug 全局唯一（分布式环境）？**  
A: 推荐雪花算法生成 64-bit ID，再 base62 编码。各节点有唯一 worker_id，不冲突。

**Q: 短链服务的读写比大概是多少？**  
A: 通常读:写 = 100:1 甚至 1000:1（生成少，访问多）。要针对读路径优化：Redis 缓存、CDN 缓存 301 响应。

**Q: 自定义 slug 如何防恶意占用？**  
A: 1. 登录才能使用自定义 slug；2. slug 黑名单（admin、api、www 等保留字）；3. 限制单用户可创建数量。
