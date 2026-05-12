from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from jose import JWTError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.schemas import LoginIn, RefreshIn, RegisterIn, TokenPair, UserOut
from app.auth.service import (
    authenticate,
    collect_permissions,
    collect_roles,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_user_with_perms,
    hash_password,
    is_refresh_valid,
    revoke_refresh,
)
from app.auth.models import User, Role
from app.core.db import get_session
from app.core.deps import CurrentUser, get_current_user
from sqlalchemy import select

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _user_to_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        roles=collect_roles(user),
        permissions=collect_permissions(user),
        created_at=user.created_at,
    )


@router.post("/login", response_model=TokenPair)
async def login(payload: LoginIn, session: Annotated[AsyncSession, Depends(get_session)]) -> TokenPair:
    user = await authenticate(session, payload.username, payload.password)
    if user is None:
        raise HTTPException(status_code=401, detail="用户名或密码错误")

    roles = collect_roles(user)
    perms = collect_permissions(user)
    access = create_access_token(user.id, roles, perms)
    refresh = await create_refresh_token(user.id)
    return TokenPair(access_token=access, refresh_token=refresh)


@router.post("/register", response_model=TokenPair)
async def register(payload: RegisterIn, session: Annotated[AsyncSession, Depends(get_session)]) -> TokenPair:
    existing = await session.execute(select(User).where(User.username == payload.username))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(status_code=400, detail="用户名已存在")

    default_role = (await session.execute(select(Role).where(Role.name == "user"))).scalar_one_or_none()
    new_user = User(
        username=payload.username,
        password_hash=hash_password(payload.password),
        display_name=payload.display_name or payload.username,
    )
    if default_role is not None:
        new_user.roles = [default_role]
    session.add(new_user)
    await session.commit()
    await session.refresh(new_user)

    # refresh 关联以拿到 roles
    user = await get_user_with_perms(session, new_user.id)
    assert user is not None
    roles = collect_roles(user)
    perms = collect_permissions(user)
    access = create_access_token(user.id, roles, perms)
    refresh = await create_refresh_token(user.id)
    return TokenPair(access_token=access, refresh_token=refresh)


@router.post("/refresh", response_model=TokenPair)
async def refresh(payload: RefreshIn, session: Annotated[AsyncSession, Depends(get_session)]) -> TokenPair:
    try:
        data = decode_token(payload.refresh_token)
        if data.get("typ") != "refresh":
            raise HTTPException(status_code=401, detail="token 类型不对")
        jti = data["jti"]
        user_id = int(data["sub"])
    except (JWTError, KeyError, ValueError):
        raise HTTPException(status_code=401, detail="无效 refresh token") from None

    if not await is_refresh_valid(jti):
        raise HTTPException(status_code=401, detail="refresh token 已失效")

    user = await get_user_with_perms(session, user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="用户不存在")

    # refresh 旋转: 旧 refresh 作废,签发新对
    await revoke_refresh(jti)
    roles = collect_roles(user)
    perms = collect_permissions(user)
    new_access = create_access_token(user.id, roles, perms)
    new_refresh = await create_refresh_token(user.id)
    return TokenPair(access_token=new_access, refresh_token=new_refresh)


@router.post("/logout", status_code=204)
async def logout(payload: RefreshIn) -> None:
    try:
        data = decode_token(payload.refresh_token)
        if data.get("typ") == "refresh":
            await revoke_refresh(data["jti"])
    except (JWTError, KeyError):
        pass  # 无效 refresh 也算登出


@router.get("/me", response_model=UserOut)
async def me(
    current: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> UserOut:
    user = await get_user_with_perms(session, current.id)
    assert user is not None
    return _user_to_out(user)
