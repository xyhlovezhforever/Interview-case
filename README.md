# 面试案例 Demo

一个用于面试现场快速演示**后端高并发/实时通信/鉴权** + **前端低代码/可视化**能力的全栈项目。

- **后端**: FastAPI + SQLite + fakeredis(零外部依赖)
- **前端**: React 18 + Vite + TypeScript + Ant Design
- **场景路由**: 每个路由对应一个复杂场景,内嵌「Demo / 原理讲解 / 关键代码」三 Tab

## 涵盖场景

| 路由 | 场景 | 核心技术 |
|------|------|----------|
| `/auth-demo` | JWT + RBAC 鉴权 | access/refresh 双 token、refresh 旋转、角色菜单、接口守卫 |
| `/seckill` | 限时秒杀 | Redis Lua 原子扣减、Redis Stream 异步落库、超卖防御 |
| `/chat` | 实时聊天 | WebSocket、Redis Pub/Sub 跨进程广播、断线重连、离线消息 |
| `/lowcode` | 低代码表单 | Schema 驱动 UI、dnd-kit 拖拽、JSON Schema 持久化 |
| `/dashboard` | 数据大屏 | ECharts 多图、1920×1080 缩放适配、SSE 数据推送 |

## 启动

### 后端

```bash
cd backend
uv sync                                                  # 创建 .venv + 装依赖
uv run python run.py --port 8000                         # 启动
```

### 前端

```bash
cd frontend
pnpm install                                              # 或 npm install
pnpm dev
```

打开 <http://localhost:5173>,用 `admin/admin` 或 `user/user` 登录。

## 实施阶段

- [x] **Phase A** — 项目骨架 + 登录 + 首页 + 路由 + RBAC 菜单
- [x] **Phase B** — JWT + RBAC 鉴权场景页 + 讲解
- [x] **Phase C** — 限时秒杀场景 + 讲解
- [x] **Phase D** — 实时聊天场景 + 讲解
- [x] **Phase E** — 低代码 + 大屏两个前端重头页 + 讲解

## 详细运行指南

见 [运行指南.md](运行指南.md) — 包含 Python 环境、依赖、启动命令、常见问题。

## 详细测试步骤

见 [测试步骤.md](测试步骤.md) — 9 个场景的演示步骤、预期结果、排查点、10 分钟演示节奏建议。

## 目录结构

详见 `backend/README.md` 与 `frontend/README.md`。
