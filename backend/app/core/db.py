from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings


class Base(DeclarativeBase):
    pass


engine = create_async_engine(settings.database_url, echo=False, future=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session


async def init_db() -> None:
    # 关键: import 所有 models 让 metadata 注册
    from app.auth import models as _auth_models  # noqa: F401
    from app.seckill import models as _seckill_models  # noqa: F401
    from app.chat import models as _chat_models  # noqa: F401
    from app.lowcode import models as _lowcode_models  # noqa: F401
    from app.notification import router as _notif_router  # noqa: F401  (触发 Notification model 注册)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
