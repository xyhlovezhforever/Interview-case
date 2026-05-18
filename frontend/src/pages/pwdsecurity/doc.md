# 密码安全与登录防护

## 1. 密码哈希：为什么不能用 MD5/SHA

| 算法 | 速度 | 盐 | 安全性 |
|---|---|---|---|
| MD5 | GPU 每秒 ~100 亿次 | 无 | ❌ 彩虹表、字典攻击 |
| SHA-256 | GPU 每秒 ~10 亿次 | 无 | ❌ 速度太快 |
| bcrypt | ~100ms/次 | 内置随机盐 | ✅ 推荐 |
| Argon2id | 可调内存+时间 | 内置 | ✅ 最新标准 |
| PBKDF2 | 可调迭代次数 | 需手动 | ✅ NIST 认可 |

**核心原则**：密码哈希必须"故意慢"，让暴力破解在计算上不可行。

```python
import bcrypt
hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12))
# rounds=12 约需 300ms，暴力破解 10 亿个密码需 ~9500 年
```

## 2. 密码强度：香农熵

熵 = 密码长度 × log₂(字符集大小)

| 密码 | 字符集 | 长度 | 熵 |
|---|---|---|---|
| `123456` | 10(数字) | 6 | 20 bits |
| `password` | 26(小写) | 8 | 37.6 bits |
| `Admin123!` | 72 | 9 | 57.6 bits |
| 随机16位混合 | 95 | 16 | 105 bits |

>60 bits = 安全；>80 bits = 非常安全。

## 3. 登录防暴力破解

```python
# Redis 计数 + 锁定
fail_key = f"login:fail:{username}"
lock_key = f"login:lock:{username}"

fails = await redis.incr(fail_key)
await redis.expire(fail_key, 300)

if fails >= 5:
    await redis.setex(lock_key, 300, "1")  # 锁定 5 分钟
    return 429, "账号已锁定"
```

**IP 维度**：还应对 IP 计数，防止攻击者切换账号绕过账号锁定。

## 4. TOTP 原理（RFC 6238）

```
secret = 随机 20 字节
counter = floor(Unix时间戳 / 30)   # 每 30 秒变一次

HOTP(secret, counter):
    h = HMAC-SHA1(secret, counter)
    offset = h[-1] & 0xF
    code = (h[offset:offset+4] 转无符号整数) & 0x7FFFFFFF
    return code % 1_000_000        # 取后 6 位
```

允许前后 1 步误差（±30s）容忍客户端时钟偏差。

## 5. 面试追问

**Q: 存储密码时加盐有什么用？**  
A: 相同密码因盐不同得到不同哈希，防止彩虹表攻击，也让攻击者无法一次性破解所有用户密码。

**Q: 如何防止 SQL 注入获取密码表？**  
A: 1. 参数化查询防 SQL 注入；2. 即使拖库也是哈希值，bcrypt 使暴力破解不可行。

**Q: TOTP 的 secret 丢了怎么办？**  
A: 提供备用恢复码（一次性使用），或通过验证邮箱/手机重置。secret 应加密存储在服务端。
