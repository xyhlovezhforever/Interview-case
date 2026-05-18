# 表单防重复提交（幂等性）

## 1. 问题场景

- 用户网络慢，多次点击「提交」按钮
- 前端 JS 没有禁用按钮，重复提交多次
- 网络超时，前端重试，服务器实际已处理

结果：重复创建订单、重复扣款、重复发货。

## 2. 幂等性定义

**幂等**：同一操作执行多次，结果与执行一次相同。

HTTP 方法幂等性：

| 方法 | 幂等 | 原因 |
|---|---|---|
| GET | ✅ | 只读，不改状态 |
| PUT | ✅ | 相同内容覆盖，结果相同 |
| DELETE | ✅ | 已删的再删也是 404 |
| POST | ❌ | 默认不幂等（每次创建新资源） |

## 3. 幂等 Token 方案

```
前端打开表单
  → GET /api/idempotent/token  → 服务端颁发 UUID token
  → 用户填表、点提交
  → POST /api/order { idempotency_key: "uuid-xxx", ...data }
  → 服务端 SETNX idem:result:uuid-xxx  ← 原子操作
    └ 成功（首次）：处理订单，保存结果
    └ 失败（重复）：直接返回已保存的结果
```

### 关键代码

```python
# 1. SETNX 原子加锁（防并发重复处理）
acquired = await redis.set(lock_key, "1", nx=True, ex=60)
if not acquired:
    # 等待已有的处理完成，返回结果
    ...

# 2. 处理完成后保存结果
await redis.setex(result_key, 300, json.dumps(result))
```

## 4. 前端防重 —— 按钮 loading

最简单的前端防重：提交时禁用按钮。

```tsx
const [submitting, setSubmitting] = useState(false);

const submit = async () => {
  setSubmitting(true);
  try {
    await api.createOrder(data);
  } finally {
    setSubmitting(false);
  }
};

<Button loading={submitting} onClick={submit}>提交</Button>
```

**注意**：按钮 loading 只能防快速双击，无法防止：网络超时重试、多Tab、刷新重提。必须配合后端幂等 token。

## 5. 实际 HTTP 标准

Stripe、Shopify 等大厂都支持 `Idempotency-Key` 请求头：

```
POST /v1/charges
Idempotency-Key: abc-123-uuid
Content-Type: application/json

{"amount": 2000, "currency": "usd"}
```

服务端收到相同 `Idempotency-Key` 的请求，直接返回第一次的响应。

## 6. 面试追问

**Q: token 有效期设多长？**  
A: 和业务场景相关。订单 token 设 5-10 分钟（超时重新获取）；支付 token 设 24 小时（防用户次日重试）。

**Q: 如果服务器处理成功，但返回时网络断了，客户端怎么知道要重试还是放弃？**  
A: 客户端重试，带相同 idempotency_key，服务端直接返回第一次的成功结果，不重复处理。

**Q: 幂等 token 需要服务端签发吗？客户端自己生成 UUID 不行吗？**  
A: 不行。客户端自生成的 token 无法被服务端验证合法性，恶意用户可以提交任意 token 绕过检查。服务端颁发的 token 包含签名或在 Redis 中注册，可校验。
