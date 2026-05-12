"""
鉴权服务层。

设计要点:
- access token 短 (15 min),refresh token 长 (7 天) — 用短 token 限制泄露损失,
  用长 refresh 减少用户重新登录的频率。
- refresh token 用 fakeredis 存「白名单」 (jti -> user_id),登出/被踢即删除。
  这是 stateless JWT + 可吊销的折中: access 仍无状态高性能,refresh 才查 Redis。
- 密码用 bcrypt + 随机 salt;passlib 自动处理。
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import Permission, Role, User
from app.core.config import settings
from app.core.fake_redis import get_redis


REFRESH_WHITELIST_PREFIX = "refresh:wl:"


def hash_password(plain: str) -> str:
    # bcrypt 限制 72 字节: 截断保证安全且确定性 (面试 demo 场景 OK,生产可加 sha256 预哈希)
    pw = plain.encode("utf-8")[:72]
    return bcrypt.hashpw(pw, bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8")[:72], hashed.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def _now() -> datetime:
    return datetime.now(timezone.utc)


def create_access_token(user_id: int, roles: list[str], permissions: list[str]) -> str:
    payload = {
        "sub": str(user_id),
        "typ": "access",
        "roles": roles,
        "perms": permissions,
        "iat": int(_now().timestamp()),
        "exp": int((_now() + timedelta(minutes=settings.access_token_expire_minutes)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


async def create_refresh_token(user_id: int) -> str:
    jti = uuid.uuid4().hex
    payload = {
        "sub": str(user_id),
        "typ": "refresh",
        "jti": jti,
        "iat": int(_now().timestamp()),
        "exp": int((_now() + timedelta(days=settings.refresh_token_expire_days)).timestamp()),
    }
    token = jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)
    redis = get_redis()
    await redis.setex(
        REFRESH_WHITELIST_PREFIX + jti,
        settings.refresh_token_expire_days * 24 * 3600,
        str(user_id),
    )
    return token


def decode_token(token: str) -> dict:
    return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])


async def revoke_refresh(jti: str) -> None:
    redis = get_redis()
    await redis.delete(REFRESH_WHITELIST_PREFIX + jti)


async def is_refresh_valid(jti: str) -> bool:
    redis = get_redis()
    return await redis.exists(REFRESH_WHITELIST_PREFIX + jti) > 0


async def get_user_with_perms(session: AsyncSession, user_id: int) -> User | None:
    stmt = select(User).where(User.id == user_id)
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


def collect_permissions(user: User) -> list[str]:
    perms: set[str] = set()
    for role in user.roles:
        for p in role.permissions:
            perms.add(p.code)
    return sorted(perms)


def collect_roles(user: User) -> list[str]:
    return sorted({r.name for r in user.roles})


async def authenticate(session: AsyncSession, username: str, password: str) -> User | None:
    stmt = select(User).where(User.username == username)
    result = await session.execute(stmt)
    user = result.scalar_one_or_none()
    if user is None or not verify_password(password, user.password_hash):
        return None
    return user


async def seed_initial_data(session: AsyncSession) -> None:
    """首次启动注入演示账号: admin/admin, user/user。"""
    existing = await session.execute(select(User).limit(1))
    if existing.scalar_one_or_none() is not None:
        return

    perm_codes = [
        ("seckill:join", "参与秒杀"),
        ("seckill:manage", "管理秒杀活动"),
        ("chat:send", "发送聊天消息"),
        ("lowcode:edit", "编辑低代码表单"),
        ("dashboard:view", "查看数据大屏"),
    ]
    perms = {code: Permission(code=code, description=desc) for code, desc in perm_codes}
    for p in perms.values():
        session.add(p)

    admin_role = Role(name="admin", description="超级管理员")
    admin_role.permissions = list(perms.values())
    user_role_obj = Role(name="user", description="普通用户")
    user_role_obj.permissions = [perms["seckill:join"], perms["chat:send"], perms["dashboard:view"]]
    session.add_all([admin_role, user_role_obj])

    admin = User(username="admin", password_hash=hash_password("admin"), display_name="管理员")
    admin.roles = [admin_role]
    user = User(username="user", password_hash=hash_password("user"), display_name="普通用户")
    user.roles = [user_role_obj]
    session.add_all([admin, user])

    await session.commit()
