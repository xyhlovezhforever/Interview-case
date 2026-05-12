# ✅ 数据大屏测试步骤

## 演示前提

- 任意账号登录

---

## 步骤 1：进入并观察推送

1. 进入 `/dashboard`

**预期**：

- 顶部显示「已接收 N 次推送 · 上次更新: HH:MM:SS」
- `N` 每秒 +1
- 6 个图表持续刷新数据

---

## 步骤 2：观察 SSE 流（关键演示点）★

1. F12 → Network → 筛选 `stream`
2. 点 `stream` 请求查看 Headers

**预期 Headers**：

- `Content-Type: text/event-stream`
- `Cache-Control: no-cache`
- `X-Accel-Buffering: no`（nginx 不要缓冲）
- Status: `200`
- Type: `eventsource`
- 一直没结束（Pending），Response 持续追加新数据

3. 点 **EventStream** Tab（Chrome 专有）

**预期**：每秒一条 data，JSON 形式

---

## 步骤 3：自适应缩放 ★

1. 拖动浏览器窗口边缘，让窗口变小/变大
2. 也可按 `Ctrl + -` / `Ctrl + +` 缩放

**预期**：

- 大屏整体**等比缩放**
- **布局不变形**（1920×1080 设计稿原比例）
- 文字、图表保持相对位置

---

## 步骤 4：数据完整性

1. 看「实时订单趋势」折线图

**预期**：

- 滑动窗口最近 60 秒数据
- 数据点光滑（不是纯随机噪声，因为后端做了 EMA 平滑）

2. 看「TOP 商品销量」柱状图

**预期**：

- 6 个产品柱子高度持续变化
- 不会瞬间从 1000 跳到 100（EMA 平滑生效）

---

## 步骤 5：组件卸载清理（演示要点）

1. F12 → Network → 找到 `stream` 请求
2. 点击侧边栏切换到 `/auth-demo`

**预期**：Network 中 stream 请求状态从 `Pending` 变为 `Cancelled` — `useEffect cleanup` 关掉了 `EventSource`，没有内存泄漏

---

## 排查点

| 现象 | 原因 | 修复 |
|------|------|------|
| 图表全是 0 / 不更新 | SSE 连接没建立 | 看 Network 是不是 401（token 过期） |
| 缩放时大屏超出边界 | 浏览器窗口太小 | 至少 1024×768 |
| 字体在 4K 屏模糊 | scale 方案的固有问题 | 见原理讲解里「坑 4：4K 屏文字模糊」 |
| 数据跳跃太剧烈 | 后端 EMA 系数不对 | 看后端 `_mock_tick()` |
