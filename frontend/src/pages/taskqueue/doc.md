# 分布式任务队列

## 1. 这个场景在生产中要解决什么问题

某些操作耗时太长，无法在 HTTP 请求中同步完成：

- 数据导出：查询大量数据 + 生成 Excel/CSV（30s ~ 5min）
- 批量邮件：给 10 万用户发邮件（需要限速，几分钟~几小时）
- 图片处理：压缩、格式转换、OCR（1s ~ 30s）
- 定时报表：凌晨聚合统计数据（几分钟）

**核心设计原则**：
1. HTTP 立即返回 `202 Accepted + task_id`，不阻塞用户
2. 任务在后台 worker 中异步执行
3. 客户端通过轮询或 SSE 订阅进度

## 2. 候选方案对比

| 方案 | 优点 | 缺点 | 适用 |
|---|---|---|---|
| **asyncio（本 Demo）** | 无依赖，零配置 | 单进程，进程重启丢任务 | 演示/轻量任务 |
| **Celery + Redis** | 生产成熟，支持重试/定时/分布式 | 配置复杂，需 Redis + Worker 进程 | 生产首选 |
| **ARQ** | async-first，轻量 | 生态比 Celery 小 | Python async 项目 |
| **BullMQ（Node）** | TypeScript 友好，功能完备 | 仅 Node.js | Node 项目 |
| **Temporal** | 可靠的工作流编排，支持长时间运行 | 较重 | 复杂业务流程 |

## 3. Celery 生产架构

```
用户           API Server          Redis               Celery Worker
 │                │                  │                       │
 │─POST /export──►│                  │                       │
 │                │─LPUSH task_queue►│                       │
 │◄─202 task_id──│                  │                       │
 │                │                  │◄──BRPOP task_queue────│
 │                │                  │                       │ 执行任务
 │                │                  │◄──HSET task:xxx:prog──│ 更新进度
 │─GET /status───►│─HGET task:xxx──►│                       │
 │◄─{progress:50}─│                  │                       │
 │                │                  │◄──HSET task:xxx:done──│ 完成
```

## 4. 任务状态机

```
        提交
  ┌───────────────────┐
  │                   ▼
  │              pending（队列中等待）
  │                   │ worker 取到
  │                   ▼
  │              running（执行中）
  │              │         │
  │       成功结束  异常/超时  │
  │            ▼       ▼   │ 用户取消
  │         success   failed│
  │                         ▼
  └──────────────────► cancelled
```

## 5. 进度推送方案

### 轮询（简单）
```
客户端每 2s 发一次：GET /api/task/{id}/status
```
缺点：延迟 ~2s，后端承受大量轮询请求

### SSE（本 Demo）
```
客户端：EventSource('/api/taskqueue/stream')
服务端：任务状态变化时 push 到所有订阅客户端
```
优点：实时推送，前端无轮询开销

### WebSocket
适合需要双向通信（客户端可暂停/恢复任务）的场景

## 6. 任务可靠性保证

| 问题 | Celery 方案 |
|---|---|
| Worker 崩溃任务丢失 | Redis 的 RPOPLPUSH（processing 队列），Worker 死后任务回队列 |
| 任务执行超时 | `soft_time_limit` / `time_limit` 参数 |
| 失败自动重试 | `autoretry_for`, `max_retries`, `retry_backoff` |
| 防止重复执行 | 幂等 task_id，执行前 Redis SETNX 加锁 |
| 任务优先级 | 多队列（critical/default/low）+ Worker 权重 |

## 7. 面试追问

**Q: HTTP 202 和 200 有什么区别？**  
A: 200 OK 表示请求已完成；202 Accepted 表示请求已接受，但处理尚未完成（可能在后台异步处理）。长任务应返回 202 + Location header 指向状态查询接口。

**Q: 如何防止同一任务被多个 Worker 同时执行？**  
A: 提交时用 Redis SETNX（SET if Not eXists）加任务锁，执行完成或超时后释放。Celery 有内置的 `@app.task(lock=True)` 支持。

**Q: Worker 挂了，任务怎么恢复？**  
A: Celery 用"确认消息"机制：Worker 取任务后，原消息不删除，执行完才 ACK 确认。若 Worker 崩溃，消息重新入队（visibility timeout 超时后）。

**Q: 任务结果存哪里？**  
A: 小结果：Redis（TTL 24h）；大结果（Excel/CSV）：OSS/MinIO，数据库存 URL；敏感结果：数据库。

**Q: 任务量暴增怎么扩容？**  
A: Celery Worker 无状态，直接横向扩容（多启动 Worker 进程/容器），不需要改代码。
