# Backend - 面试案例 Demo

FastAPI + SQLite + fakeredis,零外部依赖即可启动。

## 启动

```bash
uv sync                                       # 创建 .venv + 装依赖
uv run python run.py --port 10002              # 启动
# 或
uv run uvicorn app.main:app --reload --port 10002
```

详细说明见根目录 [`运行指南.md`](../运行指南.md)。

访问:

- API 文档: <http://localhost:10002/docs>
- 健康检查: <http://localhost:10002/api/health>

## 演示账号

启动时自动注入:

| 用户名 | 密码 | 角色 | 权限 |
|--------|------|------|------|
| admin | admin | admin | 全部权限 |
| user | user | user | seckill:join, chat:send, dashboard:view |

## 模块

- `app/core/` — 配置、DB、fakeredis、公共依赖
- `app/auth/` — JWT + RBAC (Phase B)
- `app/seckill/` — 限时秒杀 (Phase C)
- `app/chat/` — WebSocket 聊天 (Phase D)
- `app/lowcode/` — 低代码 schema 持久化 (Phase E)
- `app/dashboard/` — 大屏 SSE 数据源 (Phase E)
