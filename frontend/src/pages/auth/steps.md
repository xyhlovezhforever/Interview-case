# ✅ JWT + RBAC 测试步骤

## 演示前提

- 已登录任意账号（先用 admin 演示完整能力）

---

## 步骤 1：解析 token payload

1. 进入路由 `/auth-demo`
2. 切到 **Demo 演示** Tab
3. 查看「解析当前 access / refresh token」卡片

**预期**：

- `access payload` 看到 `sub`、`typ: "access"`、`roles: ["admin"]`、`perms: [...]`、`exp`
- `refresh payload` 只有 `sub`、`typ: "refresh"`、`jti`、`exp`
- **refresh 不带 roles/perms** — 故意的，避免敏感信息扩散

---

## 步骤 2：手动触发 refresh 旋转 + 重放攻击演示 ★

### 2.1 旋转一次

1. 点「**① 手动触发 refresh 旋转**」按钮

**预期**：

- toast 显示新 jti（如 `refresh 成功 · 新 jti=a1b2c3d4…`）
- 「refresh payload」的 jti 变成新值
- 出现新卡片「上一个 refresh」标红「已作废」，显示旧 jti
- 「旋转日志」时间线出现一条绿色记录

### 2.2 用旧 refresh 重放（核心安全演示）

1. 点「**② 用旧 refresh 重试（模拟重放攻击）**」按钮

**预期**：

- toast `✅ 重放被拒绝：refresh token 已失效`
- 日志时间线出现一条红色记录，说明旧 jti 已被删除
- **这就是攻击者偷到旧 refresh 也无法使用的核心保证**

### 2.3 反复操作

- 多次点 ① ：每次都把当前 refresh 旋转成新的（保留新的旧 refresh 副本）
- 点 ② ：每次都会失败（旧的永远是已作废状态）

> **核心特性**：refresh 旋转 — 旧 token 用一次就报废，攻击者哪怕劫持也无法重放。

---

## 步骤 3：接口权限探针

1. 用 admin 登录
2. 依次点表格里 4 个接口的「调用」按钮

**预期**：admin 全部返回 HTTP 200（绿色 Tag）

3. 退出登录，用 **user** 登录
4. 重新进 `/auth-demo`，再次拨号

**预期**：

| 接口 | user 结果 |
|------|----------|
| `seckill:join` | 🟢 200 |
| `seckill:manage` | 🟠 **403 缺少权限: seckill:manage** |
| `lowcode:edit` | 🟠 403 |
| `chat:send` | 🟢 200 |

---

## 步骤 4（进阶）：自动续期演示

1. 打开 DevTools → Application → Local Storage
2. 找到 `auth-store`，把 `accessToken` 末尾改一个字符并保存
3. 任意点接口探针

**预期**：

- Network 面板能看到 401 → 自动调 `/refresh` → 用新 token 重发 → 200
- 整个过程对用户透明

---

## 排查点

| 现象 | 原因 | 修复 |
|------|------|------|
| 登录后菜单没刷新 | localStorage 里 user 字段缺失 | 刷新页面会自动调 `/me` 补全 |
| refresh 永远 401 | 后端 `JWT_SECRET` 换过 | 清掉 `auth-store` 重登 |
| 探针全部 403 | 当前账号权限不够 | 换 admin 账号测试 |
