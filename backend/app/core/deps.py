"""
公共依赖: 从 Authorization header 解析 access token,加载当前用户,做权限校验。
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.service import decode_token, get_user_with_perms, collect_permissions, collect_roles
from app.core.db import get_session

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


class CurrentUser:
    """轻量上下文,避免把 ORM 对象到处传。"""

    def __init__(self, user_id: int, username: str, display_name: str, roles: list[str], permissions: list[str]):
        self.id = user_id
        self.username = username
        self.display_name = display_name
        self.roles = roles
        self.permissions = permissions

    def has_permission(self, code: str) -> bool:
        return code in self.permissions

    def has_role(self, name: str) -> bool:
        return name in self.roles


async def get_current_user(
    token: Annotated[str | None, Depends(oauth2_scheme)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> CurrentUser:
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未登录")
    try:
        payload = decode_token(token)
        if payload.get("typ") != "access":
            raise HTTPException(status_code=401, detail="token 类型不对")
        user_id = int(payload["sub"])
    except (JWTError, KeyError, ValueError):
        raise HTTPException(status_code=401, detail="无效 token") from None

    user = await get_user_with_perms(session, user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="用户不存在")

    return CurrentUser(
        user_id=user.id,
        username=user.username,
        display_name=user.display_name,
        roles=collect_roles(user),
        permissions=collect_permissions(user),
    )


def require_permission(code: str) -> Callable:
    """权限依赖工厂: 在 router 里 `Depends(require_permission("seckill:join"))`。"""

    async def _checker(current: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
        if not current.has_permission(code):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"缺少权限: {code}")
        return current

    return _checker


def require_role(role: str) -> Callable:
    async def _checker(current: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
        if not current.has_role(role):
            raise HTTPException(status_code=403, detail=f"缺少角色: {role}")
        return current

    return _checker
