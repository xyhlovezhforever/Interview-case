# 分布式锁

## 1. 为什么需要分布式锁

单机用 `threading.Lock()` 即可。分布式系统中多个进程/服务器同时运行，需要跨进程的互斥机制。

典型场景：
- 秒杀扣库存（防超卖）
- 定时任务（只让一个节点执行）
- 缓存重建（防缓存击穿时并发重建）

## 2. 错误做法 vs 正确做法

### ❌ 错误：SETNX + EXPIRE（非原子）

```python
redis.setnx("lock", value)    # 设置成功
redis.expire("lock", 10)      # 如果这里崩溃，永久死锁！
```

### ✅ 正确：SET NX EX（原子）

```python
acquired = await redis.set("lock", value, nx=True, ex=10)
```

`SET key value NX EX 10` 是单个原子命令，要么成功（获锁），要么失败（已被占）。

## 3. Lua 原子释放

```python
LUA_RELEASE = """
if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('del', KEYS[1])
else
    return 0
end
"""
```

为什么不能直接 DEL？：
1. 检查 value 是否是自己的（GET）
2. 删除锁（DEL）

这两步之间，锁可能已过期被别人获取，DEL 会误删别人的锁。Lua 在 Redis 单线程中原子执行，不会有竞态。

## 4. 看门狗续期

```python
async def watchdog(lock_value: str, interval: int = 5):
    while True:
        await asyncio.sleep(interval)
        renewed = await redis.eval(LUA_RENEW, 1, LOCK_KEY, lock_value, "30")
        if not renewed:
            break  # 锁已释放，停止续期
```

Redisson 默认 TTL 30s，每 10s 续期一次。

## 5. Redlock（多节点高可用）

单节点 Redis 宕机，锁消失。Redlock 算法：

```
1. 获取当前时间 t1
2. 依次向 N（奇数）个独立 Redis 节点尝试加锁
3. 成功数 >= N/2 + 1 且总耗时 < TTL，视为加锁成功
4. 实际 TTL = TTL - (now - t1)
5. 释放时向所有节点释放
```

争议：Martin Kleppmann 认为 Redlock 在时钟漂移下仍不安全，推荐用 ZooKeeper（CP 系统）。

## 6. 面试追问

**Q: 锁超时期间业务没执行完怎么办？**  
A: 看门狗续期，每隔 TTL/3 时间检查业务是否完成，未完成则 EXPIRE 续期。

**Q: Redis 主从切换期间，锁会丢失吗？**  
A: 会。主节点接受 SET 后立即返回，异步复制给从节点，若主节点宕机主从切换前数据未同步，新主不知道有锁。这是 Redlock 要解决的问题。

**Q: 分布式锁和数据库悲观锁哪个好？**  
A: DB 悲观锁（SELECT FOR UPDATE）适合需要事务的场景；Redis 锁适合跨服务、高并发的场景。DB 锁开销大，Redis 锁更轻量。
