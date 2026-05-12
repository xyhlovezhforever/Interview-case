# 接口限流（Rate Limiting）

## 1. 这个场景解决什么问题

### 为什么需要限流

任何对外暴露的接口都面临以下威胁和挑战：

**恶意攻击**
- CC 攻击（Challenge Collapsar）：攻击者用脚本对接口发起海量请求，后端连接池耗尽，合法用户无法访问
- 爬虫抓取：数据接口被竞争对手大量爬取，带宽和计算资源被白白消耗
- 密码爆破：登录接口不限速，攻击者可以暴力枚举密码

**系统保护**
- 级联雪崩：上游流量突增，下游数据库承受不住，一个服务崩垮导致整个链路雪崩
- 资源公平：共享服务中，少数高频用户消耗大量资源，影响其他用户体验

**业务合规**
- 按量计费的 API 需要限制每个租户的用量
- 政府/监管场景对数据查询频率有合规要求

### 不限流会发生什么

以一个 QPS 能力为 1000 的服务为例：

```
正常运行：  ████████████████  1000 QPS  ← 响应 50ms
流量突增：  ████████████████████████████████████  5000 QPS
           ↑ 数据库连接池满 → 排队 → 超时 → 服务不可用
           所有用户都受影响，而非只有突增的那批用户
```

真实案例：某电商大促时，商品详情接口未做限流，秒杀开始瞬间 QPS 从 500 飙到 30000，
MySQL 连接池（200 个连接）瞬间耗尽，P99 延迟从 20ms 涨到 30s，最终触发熔断，
整个商品服务 10 分钟不可用，损失超千万。

---

## 2. 候选方案对比

### 四种主流算法横向对比

| 维度 | 固定窗口 | 滑动窗口 | 令牌桶 | 漏桶 |
|------|----------|----------|--------|------|
| **原理** | 时间切等长窗口，窗口内计数 | 动态窗口，任意时刻统计过去 N 秒 | 固定速率注入令牌，有令牌才放行 | 请求进队列，固定速率流出 |
| **突发支持** | 否（硬上限） | 否（硬上限） | **是**（桶内存量令牌可突发） | 否（强制整形） |
| **边界突刺** | **有**（窗口切换瞬间可通过 2× limit） | 无 | 无 | 无 |
| **实现复杂度** | ⭐ 极简 | ⭐⭐⭐ 中等 | ⭐⭐⭐ 中等 | ⭐⭐⭐⭐ 较复杂 |
| **Redis 命令数** | 2（INCR + EXPIRE） | 4（ZADD+ZREMRANGE+ZCARD+EXPIRE） | 3（GET+SET+计算） | 4+ |
| **内存占用** | O(1) | O(N)，N=窗口内请求数 | O(1) | O(队列长度) |
| **允许等待** | 否，直接拒绝 | 否，直接拒绝 | 否，默认拒绝（可改为等待） | **是**，队列消峰 |
| **适用场景** | 内部接口、低精度要求 | 用户级 API、公平性优先 | API Gateway、B 端 SDK | 消息队列入口、强整形 |
| **生产首选** | ✅ 简单场景 | ✅ 用户维度 | ✅ 对外 Gateway | 较少单独使用 |

> 本 Demo 选择固定窗口、滑动窗口、令牌桶三种，覆盖了生产中 95% 的使用场景。
> 漏桶通常内置在消息队列（Kafka/RabbitMQ）中，不单独在应用层实现。

---

## 3. 本 Demo 的实现

### 3.1 固定窗口（Fixed Window）

```mermaid
sequenceDiagram
    participant C as 客户端
    participant A as FastAPI
    participant R as Redis

    C->>A: GET /ratelimit/probe?algorithm=fixed_window
    A->>R: INCR ratelimit:fw:{user}:{window_key}
    Note over R: window_key = floor(now/60) 按分钟分桶
    R-->>A: count = 7
    A->>R: EXPIRE ratelimit:fw:{user}:{window_key} 60
    R-->>A: OK
    alt count <= limit (10)
        A-->>C: 200 OK  X-RateLimit-Remaining: 3
    else count > limit
        A-->>C: 429 Too Many Requests  Retry-After: 53
    end
```

**关键点：**
- `window_key` = `int(time.time() / 60)` —— 每分钟一个桶
- INCR 是原子操作，无需 Lua 脚本
- EXPIRE 只在 count==1 时设置，避免每次都刷新 TTL（否则 key 永不过期或被延长）

### 3.2 滑动窗口（Sliding Window）

```mermaid
sequenceDiagram
    participant C as 客户端
    participant A as FastAPI
    participant R as Redis

    C->>A: GET /ratelimit/probe?algorithm=sliding_window
    Note over A: now_ms = int(time.time() * 1000)
    A->>R: ZADD ratelimit:sw:{user} now_ms now_ms
    A->>R: ZREMRANGEBYSCORE ratelimit:sw:{user} 0 (now_ms - 60000)
    Note over R: 清除 60 秒前的过期记录
    A->>R: ZCARD ratelimit:sw:{user}
    R-->>A: count = 8
    A->>R: EXPIRE ratelimit:sw:{user} 60
    alt count <= limit
        A-->>C: 200 OK
    else count > limit
        A-->>C: 429 Too Many Requests
    end
```

**关键点：**
- Sorted Set 的 score 用毫秒时间戳，member 也用时间戳（保证唯一性可在末尾拼 uuid）
- ZREMRANGEBYSCORE 裁掉滑动窗口之外的旧记录，确保内存不无限增长
- 需将 ZADD+ZREMRANGE+ZCARD 包在 Lua 脚本内保证原子性（见第 5 节）

### 3.3 令牌桶（Token Bucket）

```mermaid
sequenceDiagram
    participant C as 客户端
    participant A as FastAPI
    participant R as Redis

    C->>A: GET /ratelimit/probe?algorithm=token_bucket
    A->>R: GET ratelimit:tb:{user}  (返回 JSON: {tokens, last_refill})
    R-->>A: {tokens: 3.5, last_refill: 1715000000.123}
    Note over A: elapsed = now - last_refill<br/>new_tokens = min(capacity, tokens + elapsed * rate)<br/>if new_tokens >= 1: new_tokens -= 1, allow
    A->>R: SET ratelimit:tb:{user} {tokens: 2.5, last_refill: now} EX 120
    alt allowed
        A-->>C: 200 OK  X-RateLimit-Remaining: 2
    else rejected
        A-->>C: 429 Too Many Requests  Retry-After: 0.5
    end
```

**关键点：**
- 令牌数存浮点数，支持秒级以下的精确补充
- `capacity`（桶容量）= 允许的最大突发数；`rate`（注入速率）= limit/window_seconds
- 整个读-计算-写需用 Lua 脚本保证原子性，否则并发时令牌数计算不准

---

## 4. 错误案例 & 反模式

### 4.1 只在应用层限流，网关/DB 没保护（被穿透）

**错误做法：**
```
互联网 → Nginx → FastAPI（有限流） → MySQL（无限制）
                          ↑
              攻击者绕过 Nginx 直接打内网 IP
              或内部服务 bug 导致 DB 疯狂查询
```

**后果：** 应用层限流形同虚设，DB 连接池耗尽。

**正确做法：** 限流应在多层叠加：
```
WAF/CDN（IP 频率）→ API Gateway（用户/租户级）→ 应用层（接口级）→ DB 连接池上限
```

每一层都是最后的防线，不依赖上游一定正确。

---

### 4.2 固定窗口的边界突刺问题（最常被面试问到）

固定窗口在窗口切换时存在双倍突刺：

```
时间轴（每分钟窗口，limit=10）：
              59s    60s    61s    120s
               |      |      |
 window 1: ....XXXXXXXXXX  (0~60s，最后1秒打了10个请求)
 window 2: XXXXXXXXXX....  (60~120s，前1秒又打了10个请求)
                ↑
          在第 59s~61s 这 2 秒内，通过了 20 个请求
          是设计 limit 的 2 倍！
```

**数据量化：**
- 设定：limit = 1000 req/min
- 极端场景：攻击者在 59s 发 1000 个请求（全部通过），在 60s 再发 1000 个请求（全部通过）
- 实际效果：2 秒内通过了 2000 个请求，后端瞬间压力是预期的 60 倍（2000/2s vs 1000/60s）

**解决方案：**
1. 改用滑动窗口（彻底解决）
2. 固定窗口 + 降低 limit（保守设置，如 limit=600 来实际保护 1000 QPS）
3. 双层窗口：同时检查「秒级窗口」和「分钟级窗口」

---

### 4.3 限流 Key 设计错误（只按 IP，被绕过）

**错误设计：**
```python
key = f"ratelimit:{ip}"
```

**问题：**
- 同一 NAT 后面的办公网/校园网用户共享一个 IP，合法用户被误限
- 攻击者使用代理池轮换 IP，绕过 IP 维度限流

**正确设计：多维度 Key**
```python
# 用户已登录：以 UID 为主维度（防止账号级滥用）
key = f"ratelimit:{endpoint}:uid:{user_id}"

# 未登录接口：UID + IP 双维度，取更严格的那个
key_uid = f"ratelimit:{endpoint}:uid:{user_id}"
key_ip  = f"ratelimit:{endpoint}:ip:{ip}"

# 对外公开接口（无登录）：IP + User-Agent 指纹
key = f"ratelimit:{endpoint}:ip:{ip}:ua_hash:{hash(ua)[:8]}"
```

**分层限流策略（生产实践）：**
```
全局限流：所有用户合计 QPS 上限（保护服务整体）
   └── 租户限流：每个企业账号的 QPS 配额
         └── 用户限流：每个 UID 的 QPS 配额
               └── IP 限流：单 IP 兜底，防代理绕过
```

---

### 4.4 限流返回 200 而不是 429（前端无法识别）

**错误做法：**
```python
# 触发限流时依然返回 200，body 里写错误信息
return {"code": 4029, "msg": "rate limit exceeded"}
```

**后果：**
- 前端无法通过 HTTP 状态码统一拦截，需要在每个接口调用处检查 body
- 监控告警系统（通常基于 5xx 错误率）无法感知限流事件
- 调用方不知道该等多久再重试（没有 `Retry-After` 头）

**标准做法（RFC 6585）：**
```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/json
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1715001234
Retry-After: 30

{"detail": "Rate limit exceeded. Please retry after 30 seconds."}
```

前端统一在 axios 拦截器中处理 429：
```typescript
if (status === 429) {
  const retryAfter = parseInt(resp.headers['retry-after'] ?? '0');
  message.warning(`请求过于频繁，请 ${retryAfter} 秒后重试`);
  // 可实现自动重试队列
}
```

---

## 5. 核心代码逐行注释

### 滑动窗口 Sorted Set 实现（Python + Redis）

```python
import time
import uuid
import redis.asyncio as aioredis

async def sliding_window_check(
    r: aioredis.Redis,
    key: str,       # Redis key，如 "ratelimit:sw:uid:123"
    limit: int,     # 窗口内最大请求数，如 10
    window_sec: int # 窗口长度（秒），如 60
) -> tuple[bool, int]:
    """
    返回 (allowed: bool, remaining: int)
    """

    # 当前时间的毫秒时间戳（作为 Sorted Set 的 score）
    now_ms = int(time.time() * 1000)

    # 窗口起点：当前时间往前推 window_sec 秒（毫秒）
    window_start_ms = now_ms - window_sec * 1000

    # member 用"时间戳:uuid"保证唯一性
    # 如果只用时间戳，同一毫秒内两个请求会因 member 相同而被 ZADD 覆盖，
    # 导致计数偏低，误放行超限流量
    member = f"{now_ms}:{uuid.uuid4().hex[:8]}"

    # Lua 脚本：将以下 4 步打包为一个原子操作
    # 如果不用 Lua，ZCARD 拿到的数可能是另一个并发请求 ZADD 之后的值，
    # 导致两个并发请求都认为自己是第 limit 个，都被放行，实际通过 limit+1 个
    lua_script = """
local key            = KEYS[1]           -- Redis key
local now_ms         = tonumber(ARGV[1]) -- 当前时间戳（毫秒）
local window_start   = tonumber(ARGV[2]) -- 窗口起点（毫秒）
local member         = ARGV[3]           -- 本次请求的唯一 member
local limit          = tonumber(ARGV[4]) -- 限流上限
local window_sec     = tonumber(ARGV[5]) -- 窗口秒数（用于 EXPIRE）

-- 步骤1: 删除窗口之外的旧记录
-- score < window_start 的全部移除，避免内存无限增长
-- "-inf" 表示从负无穷开始，0 是最小合法 score
redis.call('ZREMRANGEBYSCORE', key, '-inf', window_start)

-- 步骤2: 将本次请求加入 Sorted Set
-- score = now_ms 用于后续按时间范围裁剪
-- 如果已有相同 member 会更新 score（但我们保证了 member 唯一，所以不会发生）
redis.call('ZADD', key, now_ms, member)

-- 步骤3: 统计当前窗口内的请求数
-- ZCARD 返回整个 key 的元素数，我们在步骤1已裁剪，所以此时全是窗口内的
local count = redis.call('ZCARD', key)

-- 步骤4: 刷新 key 的过期时间
-- 如果不设 EXPIRE，key 会永久存在；window_sec+1 是缓冲，防止刚到期时统计丢失
redis.call('EXPIRE', key, window_sec + 1)

-- 返回当前计数，由 Python 侧判断是否超限
return count
"""

    # 执行 Lua 脚本
    # KEYS[1] = key
    # ARGV[1..5] = now_ms, window_start_ms, member, limit, window_sec
    count = await r.eval(
        lua_script,
        1,            # numkeys：有 1 个 KEYS 参数
        key,          # KEYS[1]
        now_ms,       # ARGV[1]
        window_start_ms,  # ARGV[2]
        member,       # ARGV[3]
        limit,        # ARGV[4]
        window_sec,   # ARGV[5]
    )

    # count 已包含本次请求，所以 remaining = limit - count
    # 注意：如果 count > limit，remaining 为负数，我们返回 0
    remaining = max(0, limit - count)

    # count <= limit 表示本次请求在配额内，允许通过
    allowed = count <= limit

    return allowed, remaining
```

---

## 6. 性能基准

### 三种算法的 Redis 命令数对比

| 算法 | 每次请求 Redis 命令数 | 备注 |
|------|----------------------|------|
| 固定窗口 | 2（INCR + EXPIRE） | EXPIRE 可优化为仅首次设置，降至 1.X 次 |
| 滑动窗口 | 4（ZADD+ZREMRANGE+ZCARD+EXPIRE） | 包在 Lua 脚本中 = 1 次 RTT |
| 令牌桶 | 2（GET + SET） | 包在 Lua 脚本中 = 1 次 RTT |

> 注意：命令数 ≠ RTT 数。Lua 脚本打包后，多个命令只需 1 次网络往返。
> 单次 Lua 脚本执行在 Redis 6.x 上通常 < 0.1ms（本地网络 < 0.5ms）。

### 延迟对比（单节点 Redis，本地网络）

```
测试条件：Redis 6.2，8 核 VM，同机房网络延迟 0.3ms

固定窗口（无 Lua）：
  P50: 0.8ms  P99: 1.2ms  P999: 2.1ms
  QPS 上限：~120,000/s

滑动窗口（Lua 脚本）：
  P50: 0.9ms  P99: 1.4ms  P999: 2.5ms
  QPS 上限：~100,000/s

令牌桶（Lua 脚本）：
  P50: 0.8ms  P99: 1.3ms  P999: 2.2ms
  QPS 上限：~110,000/s

结论：三种算法性能差异 < 20%，实际瓶颈通常在网络延迟，不在算法本身。
```

### 内存占用对比（每个限流 Key）

```
固定窗口：~50 bytes（key + 一个整数）
令牌桶：~120 bytes（key + JSON {tokens, last_refill}）
滑动窗口：~90 bytes × 窗口内请求数（每条记录约 90 bytes）
  - limit=100，窗口 60s → 最多 100 条 → 约 9KB/用户
  - 100 万用户全在活跃期 → 约 9GB，需要评估是否可接受
```

---

## 7. 系统设计延伸

### DAU 千万级的分布式限流方案

#### 挑战
- 单 Redis 节点 QPS 上限约 10 万，DAU 千万时峰值 QPS 可能超百万
- 跨机房部署时，Redis 主从同步延迟导致短暂双倍通过

#### 方案一：Redis Cluster 分片

```mermaid
flowchart TD
    LB[负载均衡] --> A[应用节点 1]
    LB --> B[应用节点 2]
    LB --> C[应用节点 N]
    
    A -->|hash(uid) % 16384| R1[Redis Shard 1<br/>slot 0-5460]
    A -->|hash(uid) % 16384| R2[Redis Shard 2<br/>slot 5461-10922]
    A -->|hash(uid) % 16384| R3[Redis Shard 3<br/>slot 10923-16383]
    B --> R1
    B --> R2
    B --> R3
    C --> R1
    C --> R2
    C --> R3
    
    style LB fill:#fef3c7
    style R1 fill:#dcfce7
    style R2 fill:#dcfce7
    style R3 fill:#dcfce7
```

- 每个用户的限流 Key 根据 hash slot 路由到固定分片
- 同一用户的所有请求都打到同一分片，计数准确
- 单分片挂掉时，该分片负责的用户临时无法限流（降级为放行，而非拒绝）

#### 方案二：本地计数 + 异步同步（高吞吐）

```
应用节点本地内存计数（Caffeine/Guava Cache）
           ↓ 每 500ms 批量汇报
        Redis 全局计数
           ↓ 每 1s 拉取全局计数下发
        所有应用节点

优点：接口延迟从 1ms 降至 0.01ms（纯内存），Redis 压力降低 2 个数量级
缺点：存在 500ms 的误差窗口，可能短暂超限 N×500ms 的请求量
      （N = 应用节点数，节点越多超限越多）
适用：对精度要求不高的场景，如内容接口防爬，不适合计费场景
```

#### 方案三：Nginx/Envoy 网关层限流（推荐作为第一道防线）

```nginx
# nginx.conf
limit_req_zone $binary_remote_addr zone=api:10m rate=100r/s;
limit_req_zone $http_x_user_id     zone=user:10m rate=20r/s;

location /api/ {
    limit_req zone=api burst=200 nodelay;
    limit_req zone=user burst=50 nodelay;
    # 双层：IP 级 100r/s + 用户级 20r/s
    proxy_pass http://backend;
}
```

网关层限流在 TCP 层拒绝，完全不消耗应用层资源，是最高效的第一道防线。

---

## 8. 面试常见追问

### Q1：固定窗口和滑动窗口各自的使用场景是什么？

**A：**
- 固定窗口适合：内部接口防刷、对时间精度要求低、实现简单优先（如内部 BI 查询接口限 100 次/分钟）
- 滑动窗口适合：对外 API、对公平性要求高、需要精确的 QPS 控制（如开放平台的用户级限速）

固定窗口的核心缺陷是边界突刺（最坏 2× 通过量），如果业务能接受这个误差，固定窗口的低复杂度是值得的。如果不能接受，必须用滑动窗口。

---

### Q2：令牌桶和漏桶的区别是什么？什么时候用哪个？

**A：**
| | 令牌桶 | 漏桶 |
|--|--------|------|
| 突发 | 允许（桶满时） | 不允许（严格整形） |
| 超出处理 | 直接拒绝 | 入队等待 |
| 适用 | API Gateway，允许短时突发但平均受控 | 消息队列前、需要严格恒速输出的场景 |

实际上，大多数 API 限流用令牌桶，消息队列消费侧常用漏桶。

---

### Q3：限流的 Key 应该怎么设计？

**A：** 关键是"精度"和"公平性"的平衡：
1. 全局接口级（粗）：`ratelimit:{service}:{endpoint}` → 防整体过载
2. 用户级（推荐）：`ratelimit:{endpoint}:uid:{user_id}` → 精确到每个用户
3. IP 级（兜底）：`ratelimit:{endpoint}:ip:{ip}` → 防未登录用户、代理池
4. 多维度取最严格：用户限流 AND IP 限流，两个都没超才放行

---

### Q4：如果 Redis 挂了，限流怎么处理？

**A：** 有两种策略，取决于业务对安全性的要求：
- **Fail Open（默认放行）**：Redis 不可用时放行所有请求，优先保证可用性，适合非安全敏感场景
- **Fail Closed（默认拒绝）**：Redis 不可用时拒绝所有请求，优先保证安全，适合计费接口

实现上，在 Redis 操作的 try/except 里：
```python
try:
    allowed, remaining = await check_rate_limit(r, key, limit)
except RedisError:
    allowed = True    # Fail Open
    remaining = limit  # 假装剩余配额满
    logger.error("Redis unavailable, rate limit bypassed")
```

Redis 高可用方案：主从 + Sentinel，或 Redis Cluster，将单点故障概率降到极低。

---

### Q5：限流和熔断有什么区别？

**A：**
| | 限流（Rate Limiting） | 熔断（Circuit Breaker） |
|--|----------------------|------------------------|
| 目的 | 控制请求速率，保护服务不被压垮 | 隔离故障，防止级联雪崩 |
| 触发条件 | 请求数量超过阈值 | 下游错误率/延迟超过阈值 |
| 实现位置 | 调用入口（服务端） | 调用出口（客户端） |
| 恢复方式 | 时间窗口重置 | 半开状态探测 |
| 组合使用 | ✅ 两者互补，不互斥 | |

生产中两者都需要：限流保护自己，熔断保护下游。

---

### Q6：分布式场景下，如何保证多节点限流的精确性？

**A：** 核心挑战是"计数分散在多个应用节点"。

**方案1（精确）：** 所有节点的计数都走中心化 Redis，依靠 Redis 单线程保证原子性。
代价是每次请求多 1 次 Redis RTT（约 0.5~2ms）。

**方案2（近似）：** 每个节点本地计数，周期性（如 100ms）同步到 Redis，从 Redis 拉取全局状态。
代价是存在 100ms 窗口的误差，可能超限 N×100ms 的量（N=节点数）。
适合对精度要求不严的场景（如防爬虫）。

**方案3（Nginx 层）：** 在 Nginx/Envoy 网关层做第一道限流（共享 IP 层的计数），
不进入应用层的请求直接在内核层拒绝，效率最高。但粒度较粗，通常按 IP 不按用户。

生产中三者叠加：Nginx IP 限流 → Redis 用户级限流 → 本地计数补充保护。
