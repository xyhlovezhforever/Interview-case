# 缓存设计

## 1. 这个场景在生产中要解决什么问题

- **降低延迟**：DB 查询 5-50ms，Redis 缓存 <1ms，差 10-50 倍
- **减轻 DB 压力**：电商大促时，商品详情页 QPS 可达数万，全打 DB 必挂
- **三大经典问题**：缓存穿透、缓存击穿、缓存雪崩——每一个都可能把系统打垮

## 2. 三大问题及方案对比

```mermaid
flowchart TB
    Q1[缓存穿透<br/>查不存在的 key<br/>每次都打 DB] -->|解决| A1[空值缓存<br/>BloomFilter 前置过滤]
    Q2[缓存击穿<br/>热点 key 过期<br/>大量请求同时重建] -->|解决| A2[互斥锁<br/>singleflight 合并]
    Q3[缓存雪崩<br/>大批 key 同时过期<br/>或 Redis 宕机] -->|解决| A3[TTL 随机抖动<br/>多级缓存 + 熔断]

    style Q1 fill:#fee2e2,stroke:#ef4444
    style Q2 fill:#fef3c7,stroke:#f59e0b
    style Q3 fill:#fce7f3,stroke:#ec4899
    style A1 fill:#dcfce7,stroke:#10b981
    style A2 fill:#dcfce7,stroke:#10b981
    style A3 fill:#dcfce7,stroke:#10b981
```

| 问题 | 现象 | 根因 | 方案 |
|------|------|------|------|
| **缓存穿透** | 大量请求穿过缓存直接打 DB | 查询的 key 在 DB 里也不存在（恶意攻击/业务 bug） | 空值占位 + BloomFilter |
| **缓存击穿** | 某个热点 key 过期瞬间，N 个并发请求同时查 DB 重建缓存 | 热点 key 过期 + 无保护 | 互斥锁（分布式锁）+ 逻辑过期 |
| **缓存雪崩** | 大批 key 同时过期，DB 压力骤增；或 Redis 宕机，所有请求直打 DB | 批量 key 设置了相同 TTL | TTL 随机抖动 + 多级缓存 + 熔断降级 |

## 3. 本 Demo 的实现

### 架构

```mermaid
flowchart LR
    Client[前端请求] --> API[FastAPI]
    API -->|1. 查缓存| Redis[(Redis<br/>L2 缓存)]
    Redis -->|命中| API
    Redis -->|Miss + 抢锁| Lock{分布式锁}
    Lock -->|抢到| DB[(SQLite<br/>DB)]
    Lock -->|没抢到| Wait[等待 50ms 后重试]
    DB -->|结果| Redis
    Redis --> API
    API --> Client

    style Redis fill:#fee2e2,stroke:#ef4444
    style Lock fill:#fef3c7,stroke:#f59e0b
    style DB fill:#dbeafe,stroke:#3b82f6
```

### 空值缓存（防穿透）

```python
# 查到结果为 None 时，存一个特殊占位符，TTL 设短
if data is None:
    await redis.setex(cache_key, 30, "__NULL__")  # 30s 后自动失效
    return None

# 读缓存时判断占位符
if cached == "__NULL__":
    return None  # 快速返回，不打 DB
```

**为什么 TTL 设短？** DB 里确实没有的数据，后来可能被插入。占位符 TTL 太长会导致新插入的数据很长时间不可见，30s 是经验值。

### 互斥锁（防击穿）

```python
# SET key value NX EX seconds — 原子操作，只有第一个请求能成功
acquired = await redis.set(lock_key, "1", nx=True, ex=3)

if acquired:
    try:
        data = await query_db(product_id)
        ttl = 60 + random.randint(-10, 10)  # 随机 jitter 防雪崩
        await redis.setex(cache_key, ttl, json.dumps(data))
    finally:
        await redis.delete(lock_key)  # finally 确保锁一定释放
else:
    # 没抢到锁，轮询等结果
    for _ in range(5):
        await asyncio.sleep(0.05)
        cached = await redis.get(cache_key)
        if cached: return json.loads(cached)
    return await query_db(product_id)  # 兜底直查
```

**为什么用 `nx=True`？** `SET key value NX EX` 是原子操作，不用 WATCH/MULTI，避免竞态。

### TTL 随机抖动（防雪崩）

```python
# 错误：所有商品用相同 TTL，同一批次缓存同时过期
await redis.setex(f"product:{id}", 60, data)

# 正确：在基础 TTL 上加随机抖动
base_ttl = 60
jitter = random.randint(-10, 10)  # ±10s 的随机偏差
await redis.setex(f"product:{id}", base_ttl + jitter, data)
```

## 4. 错误案例 & 反模式

### 坑 1：不缓存空值，被穿透攻击打穿

```python
# 错误写法
async def get_user(user_id: int):
    cached = await redis.get(f"user:{user_id}")
    if cached:
        return json.loads(cached)
    user = await db.get(user_id)
    if user:  # 只缓存存在的数据！
        await redis.setex(f"user:{user_id}", 60, json.dumps(user))
    return user  # 不存在时每次都查 DB
```

**攻击场景**：攻击者用 `user_id=-1,-2,-3...` 发送大量请求，每次都 miss 缓存直接打 DB，DB 连接池耗尽，整个服务崩溃。

**正确做法**：
```python
if user is None:
    await redis.setex(f"user:{user_id}", 30, "__NULL__")
```

---

### 坑 2：互斥锁没有 finally，锁泄漏

```python
# 错误写法
async def get_with_lock(key):
    acquired = await redis.set(f"lock:{key}", "1", nx=True, ex=3)
    if acquired:
        data = await query_db(key)  # ← 如果这里抛异常
        await redis.delete(f"lock:{key}")  # ← 永远不会执行！
        return data
```

**现象**：`query_db` 抛出任何异常，锁就永远不会释放，直到 3s TTL 过期。这 3s 内所有请求都卡在等待状态，表现为接口突然超时 3 秒。

**正确做法**：
```python
try:
    data = await query_db(key)
    await redis.setex(cache_key, 60, json.dumps(data))
    return data
finally:
    await redis.delete(f"lock:{key}")  # 无论成功还是异常都释放
```

---

### 坑 3：缓存与 DB 更新顺序搞反（先删缓存再更新 DB）

```python
# 错误写法 — Cache-Aside 的错误姿势
async def update_product(id, data):
    await redis.delete(f"product:{id}")  # 1. 先删缓存
    # ← 这两步之间，另一个请求 miss 缓存，查 DB 拿到旧数据，重新写入缓存
    await db.update(id, data)            # 2. 再更新 DB
    # 最终缓存里是旧数据，直到 TTL 过期
```

**正确做法**：先更新 DB，再删缓存（而非更新缓存）：
```python
async def update_product(id, data):
    await db.update(id, data)            # 1. 先写 DB（source of truth）
    await redis.delete(f"product:{id}")  # 2. 再删缓存（让下次查询回源重建）
```

> 为什么是删缓存而非更新缓存？更新缓存在高并发下可能出现「新旧值顺序写入颠倒」的问题（并发写竞态），删缓存让读操作重建更安全。

---

### 坑 4：热点 key 不过期方案（逻辑过期）的幂等问题

```python
# 逻辑过期：把过期时间存进 value，Redis key 本身永不过期
async def get_with_logical_expiry(key):
    raw = await redis.get(key)
    if raw:
        obj = json.loads(raw)
        if obj["expire_at"] > time.time():
            return obj["data"]  # 未逻辑过期，直接返回
        # 逻辑过期了，异步刷新，当前请求先返回旧数据
        asyncio.create_task(refresh_cache(key))
        return obj["data"]  # ← 返回旧数据（stale-while-revalidate）
```

**注意**：`asyncio.create_task(refresh_cache(key))` 如果被调用多次（多个并发请求都检测到逻辑过期），会启动多个并发刷新任务，同时查 DB。需要加锁控制只有一个任务在刷新。

---

### 坑 5：Redis 宕机后无降级，系统直接 500

```python
# 错误写法
async def get_product(id):
    cached = await redis.get(f"product:{id}")  # Redis 宕机时抛异常
    # 异常向上传播，接口 500
```

**正确做法**：Redis 不可用时降级到直查 DB：
```python
async def get_product(id):
    try:
        cached = await asyncio.wait_for(redis.get(f"product:{id}"), timeout=0.1)
        if cached:
            return json.loads(cached)
    except (ConnectionError, asyncio.TimeoutError):
        logger.warning("Redis unavailable, fallback to DB")
    return await db.get(id)  # 降级
```

## 5. 核心代码逐行注释

### `get_product_with_mutex` 完整注释版

```python
async def get_product_with_mutex(product_id: int) -> dict | None:
    redis = get_redis()
    cache_key = f"cache:product:{product_id}"

    # ── 第一步：读缓存 ─────────────────────────────────────
    cached = await redis.get(cache_key)
    if cached is not None:
        await _incr_stat("hit")              # 命中，计数器 +1（用于计算命中率）
        if cached == NULL_PLACEHOLDER:
            return None                      # 空值占位符，说明 DB 里也没有，快速返回
        return json.loads(cached)            # 反序列化返回

    await _incr_stat("miss")                 # 未命中，统计

    # ── 第二步：抢分布式锁 ────────────────────────────────
    lock_key = f"cache:lock:{product_id}"
    acquired = await redis.set(
        lock_key,
        "1",
        nx=True,   # NOT EXISTS：只有 key 不存在时才写入，保证原子性
        ex=3,      # 3s 后自动过期，防止持锁进程崩溃导致永久死锁
    )

    if acquired:
        # ── 第三步（持锁）：查 DB，回填缓存 ────────────────
        try:
            data = await _query_db(product_id)

            if data is None:
                # DB 里没有这条数据 → 缓存空值占位符，30s TTL（短，因为可能后来插入）
                await redis.setex(cache_key, 30, NULL_PLACEHOLDER)
            else:
                # 关键：TTL 加随机抖动，防止同批次缓存同时过期引发雪崩
                ttl = 60 + random.randint(-10, 10)
                await redis.setex(cache_key, ttl, json.dumps(data))

            return data
        finally:
            # 无论成功还是异常，都必须释放锁
            # 不用 finally → DB 异常时锁 3s 内不释放 → 接口超时 3s
            await redis.delete(lock_key)
    else:
        # ── 第四步（未持锁）：等待持锁进程回填缓存 ──────────
        for _ in range(5):
            await asyncio.sleep(0.05)        # 每次等 50ms，最多等 250ms
            cached = await redis.get(cache_key)
            if cached is not None:
                await _incr_stat("hit")
                return None if cached == NULL_PLACEHOLDER else json.loads(cached)

        # 等待超时（持锁进程可能崩了），兜底直查 DB
        await _incr_stat("fallback")
        return await _query_db(product_id)
```

## 6. 性能基准

| 场景 | 命中缓存 | Miss 需查 DB（无锁竞争） | Miss 高并发（需等锁） |
|------|----------|------------------------|----------------------|
| P50 延迟 | <1ms | 60-120ms | 60-370ms |
| P99 延迟 | <2ms | 150ms | 300ms |
| QPS 上限（单实例） | ~10 万 | ~500（受 DB 限制） | ~500 |

**命中率对系统的影响**：

| 命中率 | 说明 | DB QPS（总 QPS=1万） |
|--------|------|----------------------|
| 99% | 正常水平 | 100 |
| 95% | 偏低，需排查 | 500 |
| 80% | 危险，DB 压力 ×50 倍 | 2000 |
| 0% | Redis 宕机无降级 | 10000（DB 必挂） |

**空值缓存 vs BloomFilter 对比**：

| 方案 | 内存占用 | 实现复杂度 | 误判率 | 适用场景 |
|------|---------|-----------|--------|----------|
| 空值缓存 | 高（每个不存在 key 占内存） | 极低 | 无 | key 空间有限 |
| BloomFilter | 极低（1亿 key 约 120MB） | 中 | 有（约 1%） | key 空间巨大（用户 ID 穷举） |

## 7. 系统设计延伸：多级缓存架构

```mermaid
flowchart LR
    Browser[浏览器<br/>HTTP Cache<br/>L0] --> CDN[CDN<br/>静态资源<br/>L1]
    CDN --> GW[网关<br/>本地缓存<br/>L2]
    GW --> Redis[Redis<br/>分布式缓存<br/>L3]
    Redis --> DB[(DB<br/>MySQL/PG<br/>Source)]

    style Browser fill:#eef2ff,stroke:#4f46e5
    style CDN fill:#fef3c7,stroke:#f59e0b
    style GW fill:#dcfce7,stroke:#10b981
    style Redis fill:#fee2e2,stroke:#ef4444
    style DB fill:#dbeafe,stroke:#3b82f6
```

**各层特点**：
- **L0 浏览器缓存**：Cache-Control / ETag，0 网络，但只对当前用户有效
- **L1 CDN**：静态资源 / HTML，全球边缘节点，延迟 <20ms
- **L2 网关本地缓存**：JVM 堆内存（Caffeine / Guava），<0.1ms，但容量小（通常 1k-10k 条）
- **L3 Redis**：分布式，容量大，<1ms，多实例共享

**缓存穿透到 DB 的分层防御**：
1. L2 本地缓存命中 → 0 Redis 调用
2. L2 miss + L3 命中 → 0 DB 调用
3. L2+L3 miss + 互斥锁 → 只有 1 个请求查 DB
4. Redis 不可用 → 熔断 + 降级 + 限流直查 DB

**DAU 千万级缓存设计要点**：
- **Redis Cluster 分片**：16384 slots，按 hash(key) 路由到不同节点，单集群支撑 100TB 数据
- **热点 key 探测**：Redis `OBJECT FREQ` + MONITOR 命令，自动识别 hotkey
- **热点 key 本地缓存**：探测到 hotkey 后，在应用层 JVM 本地缓存副本，彻底绕过 Redis 网络开销
- **大 Value 拆分**：单 key value > 10KB 考虑拆分或压缩（gzip），避免网络传输成为瓶颈

## 8. 面试常见追问

**Q1: 缓存穿透和缓存击穿有什么区别？**
A: 穿透是查**不存在的数据**（DB 里也没有），击穿是查**存在但缓存刚好过期**的热点数据。穿透是主动攻击或业务 bug，击穿是流量洪峰 + 过期时间巧合。

**Q2: 为什么更新数据时选择删缓存而非更新缓存？**
A: 高并发下两个写请求可能交错：A 更新完 DB 还没来得及更新缓存，B 也更新了 DB 并更新了缓存，A 再更新缓存把 B 的值覆盖了 —— 缓存里是旧值。删缓存让下次读操作重建，比直接写缓存更安全。

**Q3: Redis 宕机时系统如何保障可用性？**
A: 三层保障：1) 主从 + Sentinel 自动切换（秒级），2) 本地缓存兜底（降级但可用），3) 熔断限流保护 DB（宕机期间只放 X% 流量直查 DB）。

**Q4: 缓存一致性怎么保证（DB 和 Redis 的数据一致）？**
A: 强一致代价极高，通常选**最终一致**：写 DB 后删缓存，下次读回源重建。接受窗口期（TTL 范围内）的旧数据。要求强一致的场景（如库存、余额）走 DB，不走缓存。

**Q5: 什么是 singleflight（防击穿的另一种方式）？**
A: Go 标准库的模式：对同一个 key 的并发请求，只有第一个真正去查数据源，其他请求「搭便车」等待结果，共享同一次查询。Python 可以用 asyncio.Event 或 dict 维护 in-flight 请求表来实现。

**Q6: BloomFilter 能 100% 过滤不存在的 key 吗？**
A: 不能。BloomFilter 有误判率（false positive），判断「存在」时可能是误判（实际不存在）。但「不存在」是确定的（无漏判）。所以 BloomFilter 说「可能存在」时还要去 DB 确认；说「一定不存在」时可以直接拒绝。生产中 1% 的误判率是可接受的。

## 试试看 👉

Demo Tab 里：
1. 点「查询商品」几次，观察命中率从 0 爬升
2. 点「触发穿透」—— 查不存在的商品 ID，看空值占位符如何阻止后续穿透
3. 点「触发击穿」—— 清掉热点 key 后并发查询，互斥锁保证只打一次 DB
4. 点「触发雪崩」—— 清空所有缓存，观察统计曲线
