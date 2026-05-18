"""
FastAPI 主入口。

启动:
    python run.py --port 10002        # 推荐 (Windows 上避开 Proactor loop 兼容性问题)
    uvicorn app.main:app --port 10002 # 跨平台均可,Linux/macOS 推荐
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth.router import router as auth_router
from app.auth.service import seed_initial_data
from app.cache.router import router as cache_router
from app.chat.router import router as chat_router
from app.collab.router import router as collab_router
from app.core.config import settings
from app.core.db import SessionLocal, init_db
from app.core.fake_redis import close_redis
from app.dashboard.router import router as dashboard_router
from app.lowcode.router import router as lowcode_router
from app.notification.router import router as notification_router
from app.ratelimit.router import router as ratelimit_router
from app.seckill.router import router as seckill_router
from app.search.router import router as search_router
from app.taskqueue.router import router as taskqueue_router
from app.upload.router import router as upload_router
from app.virtuallist.router import router as virtuallist_router
from app.webrtc.router import router as webrtc_router
from app.optimistic.router import router as optimistic_router
from app.infinitescroll.router import router as infinitescroll_router
from app.shortlink.router import router as shortlink_router
from app.idempotent.router import router as idempotent_router
from app.cart.router import router as cart_router
from app.dynmenu.router import router as dynmenu_router
from app.dataio.router import router as dataio_router
from app.uvcount.router import router as uvcount_router
from app.distlock.router import router as distlock_router
from app.mq.router import router as mq_router
from app.pwdsecurity.router import router as pwdsecurity_router
from app.geo.router import router as geo_router
from app.skeleton.router import router as skeleton_router
from app.diffview.router import router as diffview_router
from app.leafletmap.router import router as leafletmap_router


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
app.include_router(collab_router)
app.include_router(webrtc_router)
app.include_router(search_router)
app.include_router(virtuallist_router)
app.include_router(taskqueue_router)
app.include_router(optimistic_router)
app.include_router(infinitescroll_router)
app.include_router(shortlink_router)
app.include_router(idempotent_router)
app.include_router(cart_router)
app.include_router(dynmenu_router)
app.include_router(dataio_router)
app.include_router(uvcount_router)
app.include_router(distlock_router)
app.include_router(mq_router)
app.include_router(pwdsecurity_router)
app.include_router(geo_router)
app.include_router(skeleton_router)
app.include_router(diffview_router)
app.include_router(leafletmap_router)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
