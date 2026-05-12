"""
FastAPI 主入口。

启动:
    python run.py --port 8000        # 推荐 (Windows 上避开 Proactor loop 兼容性问题)
    uvicorn app.main:app --port 8000 # 跨平台均可,Linux/macOS 推荐
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth.router import router as auth_router
from app.auth.service import seed_initial_data
from app.cache.router import router as cache_router
from app.chat.router import router as chat_router
from app.core.config import settings
from app.core.db import SessionLocal, init_db
from app.core.fake_redis import close_redis
from app.dashboard.router import router as dashboard_router
from app.lowcode.router import router as lowcode_router
from app.notification.router import router as notification_router
from app.ratelimit.router import router as ratelimit_router
from app.seckill.router import router as seckill_router
from app.upload.router import router as upload_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    async with SessionLocal() as session:
        await seed_initial_data(session)
    try:
        yield
    finally:
        await close_redis()


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(auth_router)
app.include_router(seckill_router)
app.include_router(chat_router)
app.include_router(lowcode_router)
app.include_router(dashboard_router)
app.include_router(ratelimit_router)
app.include_router(upload_router)
app.include_router(cache_router)
app.include_router(notification_router)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
