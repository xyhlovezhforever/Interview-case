# 电商购物车

## 1. 核心设计问题

购物车是状态管理的经典场景，面试必考：

- **存哪里**：localStorage / Cookie / 服务端？
- **未登录状态**：本地购物车如何管理？
- **登录后合并**：本地 vs 服务端数据如何合并？
- **库存一致性**：加购时 vs 下单时的库存校验时机？
- **价格一致性**：购物车里的价格何时更新？

## 2. 存储方案选型

| 方案 | 优点 | 缺点 | 适用 |
|---|---|---|---|
| localStorage | 无需登录、快 | 换设备丢失、不能跨 Tab | 轻量场景 |
| Cookie | 可设 httpOnly | 容量小（4KB）| 轻量场景 |
| Redis Hash | 快、TTL | 重启丢失（无持久化） | 会话级购物车 |
| MySQL | 持久化、可查询 | 慢 | 订单历史 |
| **Redis + MySQL**（推荐） | 读快 + 持久化 | 需同步 | 生产 |

```
用户加购 → Redis HSET cart:{uid} product_{pid} quantity
用户下单 → 从 Redis 读购物车 → 写入 MySQL orders
定时任务 → Redis 购物车定期持久化到 MySQL（防宕机丢失）
```

## 3. 未登录购物车合并策略

```
登录时：
  local = localStorage.getItem('cart')    // 本地购物车
  server = GET /api/cart                  // 服务端购物车
  
  merged = {}
  for item in server:
      merged[item.product_id] = item
  
  for item in local:
      if item.product_id in merged:
          merged[item.product_id].quantity = max(server_qty, local_qty)
      else:
          merged[item.product_id] = item
  
  PUT /api/cart/merge { local_items: merged }
  localStorage.clear()
```

**策略选择**：
- 相同商品取**最大数量**（不超库存）：体验好，不丢用户选择
- 或直接**覆盖服务端**：更简单
- 或**提示用户选择**：最灵活，但体验差

## 4. 库存校验时机

| 时机 | 优点 | 缺点 |
|---|---|---|
| 加购时校验 | 早发现问题 | 加购 → 下单 间隔长，库存可能变化 |
| 下单时校验 | 最准确 | 等到支付才发现缺货，体验差 |
| **两次都校验**（推荐） | 早提示 + 准确 | 需要两次查询 |

## 5. 价格一致性

购物车里存**快照价格**（加购时的价格）还是**实时价格**？

- **快照价格**：用户加购后价格不变（用户权益保护），但运营改价不生效
- **实时价格**：始终展示最新价，但结算价与用户看到的可能不同（引起投诉）
- **推荐**：展示实时价，但允许用户锁定价格（加入购物车锁 24h）

## 6. 面试追问

**Q: 购物车 Redis key 的过期时间怎么设？**  
A: 未登录用户（基于 session_id）30 天；登录用户永不过期（或 180 天）。用 EXPIRE 定期续期。

**Q: 如何防止超卖（多个用户同时购买同一商品）？**  
A: 购物车只做预存，真正扣库存在下单时：Redis 原子 DECR + Lua 脚本，或 MySQL `UPDATE stock = stock - 1 WHERE stock > 0 AND id = ?`。

**Q: 购物车数据量很大（用户收藏了 1000 个商品），如何分页？**  
A: Redis HSCAN 游标分页；或改用 Redis ZSET（score=加购时间），ZREVRANGE 分页取最近加购的。
