# 实时聊天

## 1. 这个场景在生产中要解决什么问题

- **实时性**: 消息发出后 1 秒内到达接收方
- **连接管理**: 几万个长连接如何维护、心跳、断线
- **跨进程分发**: 服务多实例部署时,发送者和接收者可能不在同一进程
- **消息可靠**: 用户离线期间的消息不能丢
- **顺序与去重**: 重连重发场景下的幂等

## 2. 候选方案对比

| 方案 | 实时性 | 双向 | 协议复杂度 | 适合场景 |
|------|--------|------|-----------|---------|
| 短轮询 (polling) | 差(秒级) | 单向 | 极低 | 状态偶尔变化、低优先 |
| 长轮询 (long-polling) | 中(< 1s) | 单向 | 低 | 兼容性好,降级方案 |
| SSE | 好(ms) | 服务端→客户端 | 低 | 大屏推送、订阅事件流 |
| **WebSocket** | 极好(ms) | 双向 | 中 | **聊天、协作 ✅** |
| WebTransport (HTTP/3) | 极好 | 双向 + 多路复用 | 高 | 浏览器支持还不全 |

本 Demo 选 **WebSocket**:双向、低延迟、协议成熟。

## 3. 本 Demo 的实现

### 整体架构(生产环境)

```mermaid
flowchart TB
    BA[浏览器 A] -- ws://...?token=... --> F1
    BB[浏览器 B] -- ws://...?token=... --> F2
    subgraph FastAPI 实例 1
        F1[WebSocket 路由] --> CM1[ConnectionManager<br/>本进程连接表]
    end
    subgraph FastAPI 实例 2
        F2[WebSocket 路由] --> CM2[ConnectionManager<br/>本进程连接表]
    end
    CM1 -- PUBLISH chat:room:lobby --> R[(Redis Pub/Sub<br/>channel: chat:room:*)]
    CM2 -- PUBLISH chat:room:lobby --> R
    R -- SUBSCRIBE 回调 --> CM1
    R -- SUBSCRIBE 回调 --> CM2

    style BA fill:#eef2ff,stroke:#4f46e5
    style BB fill:#eef2ff,stroke:#4f46e5
    style R fill:#fee2e2,stroke:#ef4444
```

### 单进程版(本 Demo 实际跑的)

```python
class ChatManager:
    def __init__(self):
        self._rooms: dict[str, list[ConnectionInfo]] = defaultdict(list)

    async def broadcast(self, room_id, payload):
        for conn in list(self._rooms[room_id]):
            await conn.ws.send_text(json.dumps(payload))
```

### 多进程扩展(讲解版本,生产实践)

```python
import redis.asyncio as redis

class ChatManagerWithPubSub:
    async def start_subscriber(self):
        r = redis.from_url("redis://...")
        pubsub = r.pubsub()
        await pubsub.subscribe("chat:room:*")
        async for msg in pubsub.listen():
            if msg["type"] != "message": continue
            room_id = msg["channel"].split(":")[-1]
            payload = json.loads(msg["data"])
            # 推送给本进程内该房间的所有连接
            await self._local_broadcast(room_id, payload)

    async def publish(self, room_id, payload):
        await self.redis.publish(f"chat:room:{room_id}", json.dumps(payload))
```

> 关键: **每个进程订阅同一组 channel,谁收到消息就推给自己进程内的 WS 连接**。
> 写消息的进程不需要知道接收者在哪个进程上,Redis 帮你 fan-out。

### WebSocket 路由(关键代码)

```python
@router.websocket("/ws")
async def chat_ws(ws: WebSocket, token: str, room_id: str = "lobby"):
    # 1. WS 不走 OAuth2 依赖,自己校验 token
    payload = decode_token(token)
    user_id = int(payload["sub"])
    user = await get_user(user_id)
    if "chat:send" not in user.permissions:
        await ws.close(code=4403); return

    await ws.accept()
    conn = ConnectionInfo(ws, user_id, ...)
    await manager.connect(room_id, conn)

    try:
        while True:
            text = await ws.receive_text()
            data = json.loads(text)
            if data["type"] == "ping":
                await ws.send_text('{"type":"pong"}')
                continue
            # 落库 → 广播
            msg = await save_message(...)
            await manager.broadcast(room_id, {"type":"message", ...})
    except WebSocketDisconnect:
        pass
    finally:
        await manager.disconnect(room_id, conn)
```

### 前端:重连 + 心跳

```ts
export function useWebSocket(url: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);

  const connect = () => {
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => { retryRef.current = 0; startHeartbeat(); };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      // 指数退避: 1s, 2s, 4s, 8s, max 30s
      const delay = Math.min(30000, 1000 * 2 ** retryRef.current++);
      setTimeout(connect, delay);
    };
  };

  const startHeartbeat = () => {
    setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send('{"type":"ping"}');
      }
    }, 25000);
  };
}
```

## 4. 进一步优化(生产清单)

- **传输安全**: WSS(TLS)+ token in subprotocol(而非 query string,避免 URL 日志泄露)
- **签名 ticket**: 不要直接发 access token,先 POST 换一个短期 ticket(60s),WS 连接用 ticket
- **限速**: 单连接 N 条/秒,超过断开;按用户/IP 多维限流
- **消息去重**: 客户端给每条消息生成 client_msg_id,后端 SETNX 去重 5 分钟
- **ack 机制**: 服务端推消息后等客户端 ack,N 秒未 ack 则重推;实现「至少一次」
- **离线消息**: 用户离线期间消息写 `chat:offline:{user_id}` Sorted Set,上线时拉
- **大群优化**: 万人群组用「推拉结合」——只推「轻量通知」(有新消息了),用户主动拉细节
- **未读数**: Redis HASH `chat:unread:{user_id}` { room_id → count }
- **存储分层**: 30 天热数据 PG,冷数据走对象存储(parquet)
- **审核**: 关键词过滤、敏感图鉴别(可异步走)

## 5. 面试常见追问

**Q1: WebSocket 怎么鉴权?**
A: 浏览器 WS API 不支持自定义 header,只能用:
1. URL query 带 token(本 Demo,生产里换 ticket)
2. Sec-WebSocket-Protocol header 带 token(更优)
3. 连接后第一帧发 auth 消息(协议层鉴权)

**Q2: 怎么避免心跳和"假死"?**
A:
- WS 协议层有 ping/pong frame(浏览器不暴露给 JS)
- 应用层心跳: 客户端 25s 发 ping,服务端 30s 不收消息就主动断开
- TCP keepalive 是 2 小时,太长,不能靠它

**Q3: 一个用户在两台设备登录,消息会乱吗?**
A: 不会。同一 user_id 可有多个 ConnectionInfo,广播时遍历推送。但要避免发送方自己也收到自己的消息——可以前端去重(收到 echo 检查 client_msg_id)或服务端按 user_id 排除。

**Q4: 单进程能扛多少 WS 连接?**
A: 调好 ulimit + 内核参数,单 Python 进程几万问题不大(GIL 在 IO 等待时不影响)。再大就上多进程 + Pub/Sub 横向扩展。

**Q5: 怎么实现「群消息已读回执」?**
A: 客户端读完消息后调 `POST /chat/read?last_msg_id=...`,服务端记录每用户在每房间的「已读位点」(redis HSET `chat:read:{room_id}` user_id → last_id)。其他人查询时聚合「N 人已读」。

**Q6: 用户被踢下线怎么实现?**
A: 后端把管理员要踢的 user_id 加入 `chat:kick:{user_id}` 短期 set;ConnectionManager 收到 admin 信号,主动 close 所有该用户的 WS。

## 错误案例 & 反模式

### 案例 1：WS 连接不心跳，移动网络 NAT 超时断线

**错误示例**

```python
# 服务端只管收发消息，没有任何心跳逻辑
@router.websocket("/ws")
async def chat_ws(ws: WebSocket, token: str):
    await ws.accept()
    while True:
        text = await ws.receive_text()
        await manager.broadcast(json.loads(text))
```

```ts
// 前端同样没有心跳
const ws = new WebSocket(url);
ws.onmessage = (e) => appendMessage(e.data);
```

**问题**

移动运营商 NAT 网关通常在 60 秒内无流量时自动回收 TCP 映射表条目。此后连接虽然在操作系统层面看似存在，实际上数据包已经无法到达对端。`ws.receive_text()` 会永远阻塞，客户端 `readyState` 仍显示 `OPEN`，用户以为自己在线，发出的消息实际已丢失，服务端静默地持有一个"僵尸"连接。

**正确做法**

- 客户端每 25 秒发一个应用层 ping 帧：`ws.send('{"type":"ping"}')`
- 服务端收到 ping 立即回复 pong，并重置超时计时器
- 服务端设置 30 秒无消息则主动 `await ws.close(code=1001)`
- 不能依赖 TCP keepalive（默认 2 小时），也不能依赖 WS 协议层 ping/pong（浏览器 JS 不暴露该接口）

---

### 案例 2：广播时不做异常隔离，一个断开连接使整个房间广播中断

**错误示例**

```python
async def broadcast(self, room_id: str, payload: dict):
    for conn in self._rooms[room_id]:
        # 如果 conn 已断开，send_text 会抛出 WebSocketDisconnect 或 RuntimeError
        await conn.ws.send_text(json.dumps(payload))
        # 异常未捕获，后续连接全部跳过，整个循环中断
```

**问题**

在高并发场景下，某个客户端可能在广播循环执行到一半时刚好断开。`send_text` 会抛出 `WebSocketDisconnect` 或底层网络异常，由于没有 try/except，循环直接终止，房间里后面排队的所有连接都收不到这条消息，表现为部分用户消息丢失。

**正确做法**

```python
async def broadcast(self, room_id: str, payload: dict):
    dead: list[ConnectionInfo] = []
    # list() 拷贝快照，防止遍历过程中集合被修改（见"核心代码逐行注释"）
    for conn in list(self._rooms[room_id]):
        try:
            await conn.ws.send_text(json.dumps(payload))
        except Exception:
            # 单个连接发送失败不影响其他人，记录下来稍后清理
            dead.append(conn)
    for conn in dead:
        await self.disconnect(room_id, conn)
```

---

### 案例 3：用 asyncio.Queue 做跨进程通信，多进程部署消息丢失

**错误示例**

```python
# 启动时创建一个全局队列，试图在多进程间共享
message_queue: asyncio.Queue = asyncio.Queue()

# worker 进程从队列消费并广播
async def queue_consumer():
    while True:
        payload = await message_queue.get()
        await manager.broadcast(payload["room_id"], payload)

# HTTP 端点往队列里放消息
@router.post("/send")
async def send_message(body: MessageBody):
    await message_queue.put({"room_id": body.room_id, "text": body.text})
```

**问题**

`asyncio.Queue` 是进程内的内存对象，Python 多进程（`gunicorn -w 4`、`uvicorn --workers 4`）下每个 worker 进程有独立的内存空间，队列不共享。用户 A 连接到进程 1，用户 B 连接到进程 2；进程 1 收到消息后往自己的 Queue 里放，进程 2 的 Queue 根本感知不到，用户 B 永远收不到消息。`multiprocessing.Queue` 虽然跨进程，但不支持 asyncio await，写法也很脆弱。

**正确做法**

跨进程通信必须走外部中间件：
- **Redis Pub/Sub**：最轻量，适合聊天广播（fan-out）
- **Redis Streams**：有持久化和消费者组，适合需要可靠投递的场景
- **Kafka**：大规模分区有序，适合百万级在线（见"系统设计延伸"）

```python
# 正确：通过 Redis 发布，所有进程的订阅者都能收到
async def publish(self, room_id: str, payload: dict):
    await self.redis.publish(f"chat:room:{room_id}", json.dumps(payload))
```

---

### 案例 4：历史消息一次性全量加载，内存溢出 + 前端卡死

**错误示例**

```python
# 后端：不加 LIMIT 全量查
@router.get("/chat/{room_id}/history")
async def get_history(room_id: str, db: Session = Depends(get_db)):
    messages = db.query(Message).filter(
        Message.room_id == room_id
    ).order_by(Message.created_at).all()   # 10 万条全部加载进内存
    return messages
```

```ts
// 前端：一次性渲染所有消息到 DOM
const { data } = await axios.get(`/chat/${roomId}/history`);
setMessages(data);   // 10 万个 React 节点，页面直接卡死
```

**问题**

活跃房间可能积累十万甚至百万条消息。全量加载会：
1. 数据库全表扫描，慢查询拖垮 DB
2. 服务端内存瞬间暴涨，OOM
3. 网络传输几十 MB JSON，超时或流量费飙升
4. 前端渲染 10 万个 DOM 节点，浏览器冻结数秒

**正确做法**

```python
# 后端：游标分页，每次最多返回 50 条
@router.get("/chat/{room_id}/history")
async def get_history(
    room_id: str,
    before_id: int | None = None,   # 游标（上一页最旧消息的 ID）
    limit: int = 50,
    db: Session = Depends(get_db),
):
    q = db.query(Message).filter(Message.room_id == room_id)
    if before_id:
        q = q.filter(Message.id < before_id)
    return q.order_by(Message.id.desc()).limit(limit).all()
```

前端配合**虚拟滚动**（react-window、@tanstack/virtual）：只渲染视口内可见的消息节点，其余保留位置占位。用户滚动到顶部时触发加载更多，实现无限上滚的历史消息。

---

### 案例 5：token 放 URL query 明文，在 Nginx access log 里暴露

**错误示例**

```ts
// 前端：token 拼在 URL 里
const token = localStorage.getItem("access_token");
const ws = new WebSocket(`wss://api.example.com/ws?token=${token}`);
```

**问题**

Nginx 默认 access log 格式包含完整 URL（含 query string）：

```
192.168.1.1 - - [12/May/2026:10:00:00 +0000] "GET /ws?token=eyJhbGc... HTTP/1.1" 101 ...
```

access_token 明文出现在：
- 服务器磁盘日志（运维人员可读）
- CDN/WAF 日志（第三方可读）
- 浏览器历史记录、中间代理日志
- Nginx `$request` 变量被各种监控系统采集

攻击者拿到 token 可以直接冒充用户。

**正确做法**

**方案 A：Subprotocol 携带 token（推荐）**

```ts
// 利用 Sec-WebSocket-Protocol header 传递 token，该 header 不会出现在 URL 里
const ws = new WebSocket(url, [`Bearer.${token}`]);
```

```python
# 服务端从 subprotocol 中提取
@router.websocket("/ws")
async def chat_ws(ws: WebSocket):
    token = None
    for proto in ws.headers.get("sec-websocket-protocol", "").split(", "):
        if proto.startswith("Bearer."):
            token = proto[7:]
    if not token:
        await ws.close(code=4401); return
    await ws.accept(subprotocol=f"Bearer.{token}")
```

**方案 B：连接后首帧鉴权（更通用）**

```python
@router.websocket("/ws")
async def chat_ws(ws: WebSocket):
    await ws.accept()
    # 第一帧必须是鉴权消息，5 秒内未收到则断开
    try:
        auth_frame = await asyncio.wait_for(ws.receive_text(), timeout=5.0)
        data = json.loads(auth_frame)
        assert data["type"] == "auth"
        payload = decode_token(data["token"])
    except (asyncio.TimeoutError, KeyError, AssertionError):
        await ws.close(code=4401); return
```

**方案 C：短期 ticket（最安全）**

先 `POST /chat/ticket` 换一个 60 秒有效的一次性 ticket，再用 ticket 建立 WS 连接。ticket 泄露后很快过期，且只能用一次。

---

## 核心代码逐行注释

下面展开 `ChatManager` 三个核心方法，逐行说明"为什么这样写"。

```python
from dataclasses import dataclass, field
from collections import defaultdict
import asyncio, json
from fastapi import WebSocket

@dataclass
class ConnectionInfo:
    # 使用 dataclass 而非 dict：
    # - IDE 有字段提示和类型检查（dict["user_id"] 拼错不报错，.user_id 拼错立刻红线）
    # - 可以给字段加 default_factory，比 dict 更结构化
    # - __repr__ 自动生成，调试时打印友好
    ws: WebSocket
    user_id: int
    username: str
    joined_at: float = field(default_factory=lambda: __import__("time").time())


class ChatManager:
    def __init__(self):
        # defaultdict(list)：访问不存在的 room_id 自动返回空列表，
        # 不用每次 if room_id not in self._rooms: self._rooms[room_id] = []
        self._rooms: dict[str, list[ConnectionInfo]] = defaultdict(list)

        # asyncio.Lock 用途：
        # asyncio 是单线程事件循环，看似不需要锁，但 await 处可以切换协程。
        # 例如 connect 执行到 await 某个 IO 操作时，另一个协程的 disconnect 可能
        # 同时修改同一个 list，造成"协程竞态"（coroutine race condition）。
        # Lock 确保同一时刻只有一个协程在修改 _rooms。
        self._lock = asyncio.Lock()

    # ─────────────────────────────────────────────
    # connect：新连接加入房间
    # ─────────────────────────────────────────────
    async def connect(self, room_id: str, conn: ConnectionInfo) -> None:
        async with self._lock:
            # append 本身是原子的，但结合上面的说明，
            # 在复杂场景（如先查长度再 append）仍需锁保护一致性
            self._rooms[room_id].append(conn)

        # 广播"用户加入"系统消息
        # 注意：在 lock 外广播，避免广播期间持锁阻塞其他连接的 connect/disconnect
        await self.broadcast(
            room_id,
            {
                "type": "system",
                "text": f"{conn.username} 加入了聊天室",
                "user_id": conn.user_id,
            },
            exclude_conn=conn,   # 不给自己发，自己进入时前端已有本地提示
        )

    # ─────────────────────────────────────────────
    # disconnect：连接离开房间
    # ─────────────────────────────────────────────
    async def disconnect(self, room_id: str, conn: ConnectionInfo) -> None:
        async with self._lock:
            # discard 风格：用 try/remove，连接不在列表里时不报错
            # （网络异常时可能重复调用 disconnect）
            try:
                self._rooms[room_id].remove(conn)
            except ValueError:
                pass   # 已经被移除，幂等处理

            # 房间空了就清理，避免 _rooms 字典无限增长（内存泄漏）
            if not self._rooms[room_id]:
                del self._rooms[room_id]

        # 同样在 lock 外广播"用户离开"系统消息
        # 这条消息让其他在线用户的 UI 更新成员列表
        # 不需要排除 conn，因为它已经断开，发给它也会失败并被 broadcast 内部清理
        await self.broadcast(
            room_id,
            {
                "type": "system",
                "text": f"{conn.username} 离开了聊天室",
                "user_id": conn.user_id,
            },
        )

    # ─────────────────────────────────────────────
    # broadcast：向房间内所有连接发送消息
    # ─────────────────────────────────────────────
    async def broadcast(
        self,
        room_id: str,
        payload: dict,
        exclude_conn: ConnectionInfo | None = None,
    ) -> None:
        # list(self._rooms[room_id]) ← 这里为什么要拷贝一份？
        #
        # 场景：广播 1000 个连接，循环执行到第 500 个时，第 501 个连接断开，
        # disconnect 被调用，它会 remove 这个元素。
        # 如果我们直接在原 list 上迭代，remove 会改变迭代器的内部索引，
        # 导致跳过某些元素（Python list 的经典"迭代时修改"BUG）。
        # list() 拷贝快照：广播开始时的成员列表固定下来，
        # 后续的 connect/disconnect 对本次广播循环没有影响。
        for conn in list(self._rooms.get(room_id, [])):

            # 排除指定连接（如发送者自己，或"用户加入"消息不发给加入者）
            if exclude_conn and conn is exclude_conn:
                continue

            try:
                await conn.ws.send_text(json.dumps(payload, ensure_ascii=False))
                # ensure_ascii=False：允许中文等 Unicode 字符直接输出，
                # 不转为 \uXXXX，节省约 3 倍带宽

            except Exception:
                # try/except 吞掉单个连接的发送错误而不抛出：
                #
                # 理由：某个客户端网络抖动不应该影响整个房间的广播。
                # 这里的异常通常是 WebSocketDisconnect / ConnectionResetError，
                # 意味着客户端已断开但 disconnect() 还没被触发（异步延迟）。
                # 我们静默跳过，而不是 raise——raise 会终止整个 broadcast 协程，
                # 后面的连接就收不到消息了。
                #
                # 被跳过的连接不需要在这里 remove，
                # 因为该客户端的 WebSocketDisconnect 异常
                # 最终会在 chat_ws 路由的 except 块中触发 disconnect()，
                # 完成清理。如果想提前清理，可以收集到 dead 列表再批量 disconnect。
                pass
```

---

## 性能基准

以下数据基于典型生产硬件（8 核 / 16 GB，Python 3.12，uvicorn + asyncio），仅供量级参考，实际值因硬件、网络、消息大小而异。

### 单进程 WebSocket 连接数

| 限制因素 | 默认值 | 调优后 |
|---------|--------|--------|
| 操作系统 fd 上限 (`ulimit -n`) | 1024 | 65535+ |
| 内核 `net.core.somaxconn` | 128 | 4096 |
| Python asyncio 协程开销 | ~2 KB/连接 | — |
| **实际可维持连接数** | ~1000（默认） | **1–5 万** |

> 单 Python asyncio 进程（无 GIL 竞争的 IO 等待场景）维持 1–5 万个 WebSocket 长连接是现实的。每多一个连接约消耗 2–5 KB 内存（主要是 socket buffer + 协程栈）。

### 广播延迟（进程内）

| 场景 | 延迟 |
|------|------|
| 1000 个连接广播 1 条消息（无 DB 落库） | **< 10 ms** |
| 10000 个连接广播 1 条消息 | ~80–150 ms |
| 含 DB 落库（SQLite WAL 模式） | +1–5 ms |
| 含 DB 落库（PostgreSQL 本地） | +2–8 ms |

> asyncio 单线程顺序 await，1000 个 `send_text` 约 2–5 ms 网络系统调用开销 + JSON 序列化。并发量更大时建议批量 gather：`await asyncio.gather(*[c.ws.send_text(msg) for c in conns])`。

### Redis Pub/Sub 跨进程延迟

| 路径 | 延迟 |
|------|------|
| 进程内直接广播 | **< 0.1 ms** |
| Redis Pub/Sub（本地 Redis，loopback） | **1–3 ms** |
| Redis Pub/Sub（同机房内网） | 3–10 ms |
| Redis Pub/Sub（跨地域） | 20–100 ms+ |

> 引入 Redis 的代价是每条消息多 1–3 ms 延迟（序列化 + 网络 + 反序列化），换来的是无限水平扩展能力。对聊天场景（用户感知 < 100 ms 即可）完全可以接受。

### 消息落库

| 存储 | 写入延迟 | 备注 |
|------|--------|------|
| SQLite（WAL 模式） | 1–5 ms/条 | 单机，不支持多进程写 |
| PostgreSQL（本地） | 2–8 ms/条 | 支持并发写 |
| PostgreSQL（网络） | 5–20 ms/条 | 视网络延迟 |
| Redis LPUSH（纯内存） | < 0.5 ms/条 | 无持久化保障 |

> 本 Demo 用 SQLite WAL，单进程写无问题。生产多进程切换到 PostgreSQL，并对 `(room_id, created_at)` 建联合索引以加速历史消息分页查询。

### 心跳包开销

| 指标 | 值 |
|------|-----|
| ping 帧内容 | `{"type":"ping"}` = **15 字节** |
| 发送频率 | 每 25 秒一次 |
| 单连接每小时流量 | ~2.1 KB（上行） |
| 单连接每年流量 | **< 1 MB**（上行） |
| 1 万连接心跳带宽 | ~6 Kbps（可忽略） |

> 心跳是"连接保活"最廉价的方式，年流量不足 1 MB，不用担心流量成本。

---

## 系统设计延伸：支撑 100 万在线

当在线用户量达到百万级，单进程 + Redis Pub/Sub 不再够用，需要分层专业化的架构。

### 整体架构分层

```
┌─────────────────────────────────────────────────────────────────┐
│  客户端（浏览器 / App）                                           │
└─────────────┬──────────────────────────────────┬───────────────┘
              │ WebSocket 长连接                  │
┌─────────────▼──────────────────────────────────▼───────────────┐
│  连接层（Gateway）                                               │
│  Centrifugo × N  /  nginx-push-stream  /  自研 WS 网关           │
│  职责：只维护连接、心跳、鉴权、路由；不做业务逻辑                    │
└─────────────┬──────────────────────────────────┬───────────────┘
              │ 发布消息（HTTP/gRPC）              │ 订阅推送
┌─────────────▼────────────────┐  ┌──────────────▼───────────────┐
│  消息层（Kafka）               │  │  业务服务层（FastAPI × N）      │
│  Topic：chat-messages          │  │  落库、鉴权、限速、审核          │
│  按 room_id 分区，保证有序      │  └──────────────────────────────┘
└─────────────┬────────────────┘
              │ Consumer Group
┌─────────────▼────────────────────────────────────────────────────┐
│  存储层                                                            │
│  热数据：Redis Sorted Set（score=timestamp，保留最近 7 天）          │
│  冷数据：Cassandra / HBase（写多读少，按 room_id + 时间范围查）       │
│  媒体文件：对象存储（S3 / OSS），消息体只存 URL                       │
└───────────────────────────────────────────────────────────────────┘
```

### 连接层（Gateway）

专门处理 WebSocket 长连接，不做任何业务逻辑：

- **Centrifugo**：Go 编写的开源 WS 网关，单节点支持 100 万连接，内置 channel 订阅、presence、历史消息 API，支持 Redis/Kafka 作为后端
- **nginx-push-stream**：轻量，适合只需 SSE/长轮询的场景
- **自研网关**：用 Go/Rust 写，极致性能，但维护成本高

连接层与业务层解耦的好处：业务服务可以随时重启、扩缩容，不影响已建立的 WS 连接。

### 消息层（Kafka）

```
Topic: chat-messages
分区策略: hash(room_id) % partition_count

Partition 0: room_0001, room_0005, room_0009 ...
Partition 1: room_0002, room_0006, room_0010 ...
Partition 2: room_0003, room_0007, room_0011 ...
```

- **同一房间的消息落同一 Partition**，保证消息全局有序（Kafka 只保证单 Partition 有序）
- Consumer Group 1：负责落 DB（Cassandra/PG）
- Consumer Group 2：负责推送到 WS 网关（调 Centrifugo API）
- Consumer Group 3：负责异步审核（关键词过滤、图片鉴别）

Kafka vs Redis Pub/Sub 的选择：
| | Redis Pub/Sub | Kafka |
|--|--------------|-------|
| 持久化 | 无（网络瞬断即丢） | 有（可回放） |
| 延迟 | 1–3 ms | 5–15 ms |
| 吞吐 | ~10 万/s（单节点） | ~百万/s（集群） |
| 适合规模 | 10 万以下在线 | 百万级 |

### 存储层

**热数据：Redis Sorted Set**

```
Key:   chat:history:{room_id}
Score: Unix timestamp（毫秒）
Member: 序列化的消息 JSON

# 写入
ZADD chat:history:lobby 1715500800000 '{"id":12345,"text":"hello",...}'

# 分页查询最近 50 条
ZREVRANGEBYSCORE chat:history:lobby +inf -inf LIMIT 0 50

# 定时清理 7 天前的数据（节省内存）
ZREMRANGEBYSCORE chat:history:lobby -inf {7_days_ago_ts}
```

**冷数据：Cassandra**

Cassandra 写多读少的特性完美匹配聊天记录场景：

```sql
CREATE TABLE chat_messages (
    room_id  TEXT,
    msg_id   BIGINT,       -- Snowflake ID（有序）
    user_id  BIGINT,
    content  TEXT,
    PRIMARY KEY (room_id, msg_id)
) WITH CLUSTERING ORDER BY (msg_id DESC);

-- 分页查询：游标翻页
SELECT * FROM chat_messages
WHERE room_id = 'lobby' AND msg_id < {cursor}
LIMIT 50;
```

### 大群优化：超 500 人从"推"改"拉+通知"

**纯推模式的问题**：10000 人群，每条消息要推送 10000 次，1 条/秒的消息速率 = 1 万次 WS send/s，广播延迟随群人数线性增长。

**推拉结合方案**：

```
发消息时：
  1. 消息落 DB（Kafka → Consumer → Cassandra）
  2. 只推一个"轻量通知"给所有在线成员：
     {"type": "new_message_notify", "room_id": "big_room", "last_msg_id": 99999}
     （通知包极小，只有 ~50 字节）

客户端收到通知后：
  3. 主动调 GET /chat/{room_id}/messages?after={last_seen_id}
  4. 拉取 diff，渲染新消息
```

这样每条消息的广播成本从 O(N × 消息大小) 降为 O(N × 50字节)，N=10000 时节省约 95% 带宽。

### 消息 ID：Snowflake 算法

全局唯一、有序、不依赖 DB 自增、支持分布式生成：

```
 0  | 41 bits timestamp | 10 bits machine_id | 12 bits sequence
 ↑                               ↑                    ↑
符号位（0）      毫秒级时间戳（可用 69 年）   机器标识     同毫秒内序号（最多 4096/ms）
```

```python
class SnowflakeIDGenerator:
    def __init__(self, machine_id: int):
        self.machine_id = machine_id & 0x3FF   # 10 bits
        self.sequence = 0
        self.last_ts = -1
        self._epoch = 1700000000000   # 自定义起始纪元（2023-11-14）

    def next_id(self) -> int:
        ts = int(time.time() * 1000) - self._epoch
        if ts == self.last_ts:
            self.sequence = (self.sequence + 1) & 0xFFF
            if self.sequence == 0:
                # 同毫秒内序号溢出，等到下一毫秒
                while ts <= self.last_ts:
                    ts = int(time.time() * 1000) - self._epoch
        else:
            self.sequence = 0
        self.last_ts = ts
        return (ts << 22) | (self.machine_id << 12) | self.sequence
```

客户端用 Snowflake ID 去重（相同 ID 的消息只渲染一次）+ 排序（ID 有序等价于时间有序），解决重连重发场景下的幂等问题，也避免了客户端依赖服务端时钟同步。

---

## 试试看 👉

切到 Demo Tab:
1. 当前账号已自动连接公共大厅(room_id=lobby)
2. 输入框打字,按 Enter 发送(Shift+Enter 换行)
3. 开第二个无痕窗口,登录另一个账号,看消息双向同步
4. 关掉一个窗口再开 — 历史消息会自动加载(从 DB 读最近 50 条)
