# 协同编辑（Yjs + WebSocket）

## 1. 这个场景在生产中要解决什么问题

- **多人同时编辑同一份文档**：每个人本地都能编辑（不等服务器确认）
- **网络分区/离线**：断线期间修改不丢，回线自动合并
- **顺序与一致性**：A、B 几乎同时改同一处，最终所有客户端收敛到同一份内容
- **远端光标 / 选区**：能看到对方现在在哪里改

## 2. 候选方案对比

| 方案 | 核心思想 | 优点 | 缺点 |
|---|---|---|---|
| **悲观锁** | 同一时刻只准一人编辑 | 实现极简 | 体验差，不能多人并发 |
| **OT (Operation Transform)** | 服务端把并发操作变换到一致顺序（Google Docs 早期） | 历史/光标语义清晰 | 必须有中心服务器；变换函数复杂、容易写错 |
| **CRDT (本 Demo ✅ Yjs)** | 数据结构本身满足"并发更新可交换"，无需中心仲裁 | 离线友好、P2P 友好、库成熟（Y.Text/Y.Array/Y.Map） | 元数据有额外开销；删除标记需要 GC |

> Y.Text 是 Yjs 提供的一个**字符串 CRDT**：插入用 Lamport 时间戳分配可比较的 ID，删除只打 tombstone。任意顺序合并增量都得到相同结果。

## 3. 本 Demo 的实现

### 整体数据流

```mermaid
flowchart LR
    A[浏览器 A<br/>Y.Doc] -- update bytes (b64) --> S
    B[浏览器 B<br/>Y.Doc] -- update bytes (b64) --> S
    S{FastAPI<br/>CollabManager} -- 增量历史回放 --> N[新连接 C]
    S -- 转发 update --> B
    S -- 转发 update --> A
    style S fill:#fee2e2,stroke:#ef4444
```

### 协议（教学版本，非官方 y-websocket）

为了让面试时讲解清楚，没有走官方 y-websocket 的 sync step1/2 + awareness 二进制协议，而是用一个朴素 JSON：

| 方向 | 消息 | 说明 |
|---|---|---|
| C → S | `{"type":"update","data":"<b64>"}` | 一次 Y.Doc 增量 |
| S → C (新进) | `{"type":"sync-replay","updates":["<b64>",...]}` | 历史增量全量回放，客户端 `Y.applyUpdate` |
| S → 其它 C | `{"type":"update","data":"<b64>","from":<uid>}` | 广播 |
| C → S | `{"type":"awareness","state":{...}}` | 光标/选区（不入历史） |
| S → C | `{"type":"system","event":"join"/"leave","online":[...]}` | 房间状态 |

差异：官方协议有 sync step1/2（state vector 协商，只发对方缺失的增量）和压缩。本 Demo 的全量回放简单，但房间在内存里**长时间运行后历史会膨胀**——生产应该定期 `Y.encodeStateAsUpdate(doc)` 做快照、截断历史。

### Yjs 核心 API 用了哪些

```ts
import * as Y from 'yjs';

const ydoc = new Y.Doc();
const ytext = ydoc.getText('content');

// 监听本地/远端变更后的最终状态
ytext.observe(() => render(ytext.toString()));

// 本地输入 → 计算 diff 写入 Y.Text（不直接 set 整段，否则丢失光标）
ydoc.transact(() => {
  ytext.delete(start, len);
  ytext.insert(start, inserted);
}, /* origin */ 'local');

// 增量序列化：把本次事务变更打成 bytes 发给服务端
ydoc.on('update', (update, origin) => {
  if (origin === 'remote') return;          // 远端来的不再回发
  ws.send(JSON.stringify({ type: 'update', data: toB64(update) }));
});

// 收到远端增量 → 合并（标记 origin='remote' 避免回环）
Y.applyUpdate(ydoc, fromB64(msg.data), 'remote');
```

### 为什么不直接同步整段字符串

如果每次都把整段 textarea 内容覆盖给对方：
1. 光标位置会丢
2. 并发修改会互相覆盖（last-write-wins）
3. 字符串越长，带宽浪费越严重

CRDT 增量只描述「在 ID=xxx 后面插入 y」这种细粒度操作，天然解决并发。

## 4. 离线/断网怎么办

- 客户端：WS 关闭后，本地仍可继续编辑 `ydoc`（Yjs 完全本地工作）
- 重连后：把累积的本地 update 重新发送即可；服务端的历史也会回放下来
- Yjs 内部用 Lamport 时钟保证顺序不会冲突，最终都收敛

> 进阶：可以用 `IndexedDB` 持久化 `ydoc`，关页面再开还在；或者用 `y-webrtc` 走 P2P 完全去中心化。

## 5. 多进程扩展

和 chat 模块一样，单进程方案换成 Redis Pub/Sub 即可。每个 room 一个 channel，转发 binary update。历史快照写到 Redis Hash 或对象存储。
