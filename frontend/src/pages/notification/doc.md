# 消息通知中心

## 1. 这个场景在生产中要解决什么问题

- **站内信**：系统事件（订单状态变更、秒杀结果）需要实时告知用户
- **未读红点**：用户切换页面后，顶栏铃铛要实时更新未读数
- **已读管理**：支持单条已读、批量已读、全部已读
- **实时推送**：用 SSE 让新消息秒级到达，不用轮询

## 2. 架构

```mermaid
flowchart LR
    Admin[管理员<br/>发送通知] -->|POST /notification/send| API[FastAPI]
    API -->|写入| DB[(SQLite<br/>notification 表)]
    API -->|HINCRBY| Redis[(Redis<br/>未读计数)]
    API -->|推入 Queue| Q[asyncio.Queue<br/>每个用户一个]
    Q -->|SSE 流| Browser[浏览器<br/>实时更新铃铛]

    Browser2[其他标签页] -->|SSE 流| Q

    style Admin fill:#eef2ff,stroke:#4f46e5
    style Redis fill:#fee2e2,stroke:#ef4444
    style Q fill:#fef3c7,stroke:#f59e0b
    style Browser fill:#dcfce7,stroke:#10b981
```

## 3. 本 Demo 的实现

### 数据模型

```python
class Notification(Base):
    __tablename__ = "notifications"
    id: int
    user_id: int              # 接收者
    type: str                 # info / success / warning / error
    title: str
    content: str
    link: str                 # 点击跳转的路由
    is_read: bool             # 已读状态
    created_at: datetime
```

### 未读计数（Redis HASH）

```python
# 写入时：O(1)，无需扫全表
await redis.hincrby("notif:unread", str(user_id), 1)

# 读取时：O(1)
unread = await redis.hget("notif:unread", str(user_id))
```

**为什么用 Redis HASH 而不是 COUNT(*)?**
- `SELECT COUNT(*) WHERE is_read=0 AND user_id=?`：每次都扫索引，10 万条记录时约 5-10ms
- Redis HGET：内存操作，<0.2ms，频繁轮询场景下差异显著
- 代价：需要维护数据一致性（读消息时同步 HINCRBY -1）

### SSE 推送

```python
# 用户连接时，向其 Queue 注册
q: asyncio.Queue = asyncio.Queue()
_user_queues.setdefault(user_id, []).append(q)  # 支持同一用户多标签页

# 发送消息时，遍历用户的所有 Queue 推送
async def _push_to_user(user_id: int, payload: dict):
    for q in _user_queues.get(user_id, []):
        await q.put(payload)

# SSE 生成器：30s 无消息发一次心跳
async def _gen():
    while True:
        try:
            msg = await asyncio.wait_for(q.get(), timeout=30)
            yield f"data: {json.dumps(msg)}\n\n"
        except asyncio.TimeoutError:
            yield 'data: {"type":"heartbeat"}\n\n'
```

### 前端订阅

```ts
useEffect(() => {
  const es = new EventSource(`/api/notification/stream?token=${token}`);
  es.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'heartbeat') return;
    setUnreadCount(msg.unread_count);   // 更新铃铛红点
    setMessages(prev => [msg, ...prev]); // 插入新消息
  };
  return () => es.close();
}, [token]);
```

## 4. 错误案例 & 反模式

### 坑 1：用轮询代替 SSE，每秒一次查未读数

```ts
// 错误写法 — 轮询
useEffect(() => {
  const id = setInterval(async () => {
    const { data } = await axios.get('/api/notification/unread-count');
    setUnreadCount(data.count);
  }, 1000);  // 每秒一次
  return () => clearInterval(id);
}, []);
```

**问题**：
- 1 万在线用户 × 1次/秒 = 1 万 QPS，全是无效请求（大多数时候未读数没变）
- 每次请求都需要鉴权 + Redis 查询 + 序列化，浪费严重

**正确做法**：SSE 长连接，只在有新消息时服务端主动推，0 轮询。有新消息时才触发 onmessage。

---

### 坑 2：标记已读时忘记同步 Redis 未读计数

```python
# 错误写法
async def mark_read(ids: list[int], user_id: int):
    await db.execute(
        "UPDATE notifications SET is_read=1 WHERE id IN :ids AND user_id=:uid",
        {"ids": ids, "uid": user_id}
    )
    # 忘记更新 Redis！
    # 此后 Redis 里的未读数永远不会减少
    # 前端铃铛红点一直不消失
```

**正确做法**：
```python
count = len(rows_marked)
await redis.hincrby("notif:unread", str(user_id), -count)
# 注意加 max(0, ...) 防止计数变负数（并发场景下可能多减）
new_count = max(0, current - count)
await redis.hset("notif:unread", str(user_id), new_count)
```

---

### 坑 3：SSE Queue 不清理，内存泄漏

```python
# 错误写法
_user_queues: dict[int, list[asyncio.Queue]] = {}

@router.get("/stream")
async def stream(user_id: int):
    q = asyncio.Queue()
    _user_queues.setdefault(user_id, []).append(q)
    async def _gen():
        while True:
            msg = await q.get()
            yield f"data: {json.dumps(msg)}\n\n"
    return StreamingResponse(_gen(), ...)
    # 连接断开后，q 仍然留在 _user_queues 里
    # 每次连接都追加，列表无限增长
```

**正确做法**：用 `finally` 在连接断开时清理：
```python
async def _gen():
    try:
        while True:
            msg = await asyncio.wait_for(q.get(), timeout=30)
            yield f"data: {json.dumps(msg)}\n\n"
    finally:
        queues = _user_queues.get(user_id, [])
        if q in queues:
            queues.remove(q)  # 连接断开时从列表里删除
```

---

### 坑 4：发送通知后不推 SSE，用户要刷新页面才能看到

```python
# 错误写法 — 只写 DB，没有实时推送
async def send_notification(payload):
    notif = Notification(...)
    await db.save(notif)
    # 没有 push！用户要等下次轮询或手动刷新才能看到
```

**正确做法**：写 DB 后立即推 SSE：
```python
await db.save(notif)
await _push_to_user(payload.user_id, _row_to_dict(notif))  # 实时推送
```

---

### 坑 5：通知内容没有 link 字段，用户看到通知不知道去哪里

```python
# 错误：通知只有标题和内容，没有跳转链接
class Notification:
    title: str
    content: str
    # 没有 link 字段
```

**结果**：「您的订单已支付成功」，用户点了... 什么都没发生，只能自己去找订单页。通知的核心价值是引导用户到相关页面，没有跳转等于废了一半功能。

## 5. 核心代码逐行注释

```python
@router.post("/send")
async def send_notification(
    payload: SendIn,
    _admin: Annotated[CurrentUser, Depends(require_role("admin"))],  # 只有 admin 才能发，普通用户发公告是权限漏洞
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    # 1. 落库：消息持久化，用户刷新页面或离线重连后仍能看到历史消息
    notif = Notification(
        user_id=payload.user_id,
        type=payload.type,           # info/success/warning/error，前端根据 type 显示不同颜色
        title=payload.title,
        content=payload.content,
        link=payload.link,           # 点击跳转路由，空字符串表示无跳转
    )
    session.add(notif)
    await session.commit()
    await session.refresh(notif)     # 刷新以获取 DB 生成的 id 和 created_at

    # 2. 更新 Redis 未读计数：O(1)，比 COUNT(*) 快 50-100 倍
    unread = await _incr_unread(payload.user_id)

    # 3. 实时推送：把消息推入用户的 SSE Queue，前端铃铛立即更新
    data = _row_to_dict(notif)
    data["unread_count"] = unread    # 附带最新未读数，前端不需要再查一次
    await _push_to_user(payload.user_id, data)

    return {"id": notif.id, "message": "已发送"}
```

## 6. 性能基准

| 操作 | 实现 | 延迟 | QPS |
|------|------|------|-----|
| 查未读计数 | Redis HGET | <0.2ms | 10 万+ |
| 查未读计数 | DB COUNT(*) | 5-20ms | ~5000 |
| 标记已读（10条） | DB UPDATE + Redis HINCRBY | <10ms | ~3000 |
| SSE 推送（1000 在线用户） | asyncio Queue | <5ms | — |
| 消息列表（20条） | DB SELECT + 分页 | <5ms | ~5000 |

**SSE 连接内存**：每个 asyncio.Queue 约 1KB，1 万在线用户约 10MB，可忽略不计。

## 7. 系统设计延伸：百万用户通知系统

```mermaid
flowchart TB
    Producer[业务系统<br/>订单/支付/风控] -->|发消息| MQ[消息队列<br/>Kafka/RabbitMQ]
    MQ -->|消费| Worker[通知 Worker<br/>多实例并行]
    Worker -->|写| DB[(消息存储<br/>MySQL 分库分表)]
    Worker -->|HINCRBY| Redis[(Redis Cluster<br/>未读计数)]
    Worker -->|PUBLISH| PubSub[Redis Pub/Sub]
    PubSub -->|推送| Gateway[长连接网关<br/>Centrifugo/自研]
    Gateway -->|SSE/WS| Users[用户浏览器]
```

**关键设计**：
- **消息队列解耦**：业务系统只管发事件，通知 Worker 异步消费，互不影响
- **通知类型分优先级**：安全告警（最高）> 订单状态（高）> 营销推广（低），分队列消费
- **用户分组推送**：百万用户群发通知时，按 user_id % N 分桶，Worker 分批处理，避免一次性打爆 DB
- **未读数分片**：Redis Cluster 下，`notif:unread` 按 user_id hash 分片，单 key 不成为热点
- **消息去重**：Kafka 消费加幂等（业务 ID 去重），避免网络重试导致用户收到重复通知

## 8. 面试常见追问

**Q1: 为什么不直接 COUNT(*) 查未读数，非要用 Redis？**
A: COUNT(*) 需要扫索引，用户有 10 万条消息时约 5-20ms。顶栏铃铛每个页面都要查，高峰时几千并发 × 20ms = DB 不堪重负。Redis HINCRBY 是纯内存 O(1)，<0.2ms，成本差 100 倍。

**Q2: Redis 里的未读计数和 DB 里的 is_read 怎么保证一致？**
A: 最终一致。标记已读时：先更新 DB（source of truth），再减 Redis 计数。如果 Redis 操作失败，下次用户查列表时可以对比 DB 重新计算并修复。允许短暂不一致（最多显示多几个未读），不影响核心功能。

**Q3: 用户同时开了 3 个标签页，都能收到通知吗？**
A: 能。`_user_queues[user_id]` 是一个 list，每个标签页的 SSE 连接都注册一个 Queue，发送时遍历所有 Queue 推送。

**Q4: 服务重启后，在线用户的 SSE 连接断了怎么办？**
A: 前端收到 onerror 后自动重连（EventSource 原生支持，浏览器 3s 后重连）。重连后服务端推一次当前未读数，前端从 /api/notification/list 拉一次历史消息补全断连期间的内容。

**Q5: 如何实现「@ 我」的高亮通知？**
A: 在 Notification 的 type 字段加一个 `mention` 类型，content 里存被 @ 的消息 ID 和上下文。前端对 `type=mention` 做特殊样式（铃铛红点加数字角标）。

## 试试看 👉

- 点「发送演示通知」，看顶栏铃铛数字立即增加（SSE 实时推送）
- 点通知条目标记已读，铃铛数字减少
- 开第二个浏览器标签，两个标签页的铃铛同步更新
- 「全部已读」清空铃铛
