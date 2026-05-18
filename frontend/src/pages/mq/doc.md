# 消息队列削峰（Redis Stream）

## 1. 削峰填谷原理

```
            流量洪峰
   ▲ QPS
   │  ████
   │ ██████
   │████████──────────── 上游能力上限
   │          ▼消费速率（平稳）
   └──────────────────→ 时间

生产者（快）→ [Queue] → 消费者（慢但稳定）
```

消息队列把突发流量"削"掉，消费者按照自己的处理能力稳定消费，避免下游过载。

## 2. Redis Stream vs 其他方案

| 方案 | 优点 | 缺点 | 适用 |
|---|---|---|---|
| Redis List (LPUSH/BRPOP) | 简单 | 无消费者组、无历史消息 | 简单任务队列 |
| **Redis Stream** ✅ | 消费者组、PEL、历史消息 | 单节点瓶颈 | 中等规模 |
| Kafka | 超高吞吐、持久化、分区 | 重量级，运维复杂 | 大规模日志/事件 |
| RabbitMQ | 功能丰富、AMQP协议 | 吞吐不如 Kafka | 复杂路由场景 |

## 3. Redis Stream 核心概念

```
Stream: 一个有序的消息日志
  ├── Entry: {id: 1620000000000-0, fields: {key: value}}
  └── ConsumerGroup:
        ├── Consumer: worker-1 (处理某些消息)
        ├── Consumer: worker-2 (处理其他消息)
        └── PEL: 已读未确认的消息（等待 XACK）
```

**消费者组保证**：同一消息只被组内一个消费者处理。

## 4. ACK 机制与 PEL

```python
# 读取消息（进入 PEL）
messages = await redis.xreadgroup(GROUP, CONSUMER, {STREAM: ">"}, count=10)

# 处理消息...
try:
    process(message)
    await redis.xack(STREAM, GROUP, msg_id)  # 成功：从 PEL 移除
except:
    # 失败：消息留在 PEL，可被重新投递
    pass

# 查看 PEL（超时未确认的消息）
pending = await redis.xpending(STREAM, GROUP)
# XCLAIM 转移超时消息给其他消费者处理
```

## 5. 死信队列（DLQ）

消息重试超过 N 次后移入死信队列，供人工处理：

```python
MAX_RETRIES = 3

for msg_id, fields in pending_messages:
    if fields["delivery_count"] >= MAX_RETRIES:
        await redis.xadd("stream:dlq", fields)
        await redis.xack(STREAM, GROUP, msg_id)
```

## 6. 面试追问

**Q: Redis Stream 和 Kafka 如何选？**  
A: <100万消息/天且无严格持久化要求用 Redis Stream（更轻量）；大规模、需要回放、多消费者群用 Kafka。

**Q: 消费者挂了，消息会丢吗？**  
A: 不会。未 XACK 的消息留在 PEL，用 XAUTOCLAIM 可将超时消息转移给其他消费者继续处理。

**Q: 如何保证消息顺序？**  
A: Stream 全局有序，单消费者严格顺序；消费者组时，同一 partition（Stream）内有序，不同 worker 并行消费时不保证全局顺序。
