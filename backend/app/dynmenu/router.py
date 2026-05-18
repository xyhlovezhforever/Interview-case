"""
动态菜单权限路由演示。

场景：后端根据当前用户角色，动态下发可访问的菜单树和路由列表。
前端基于返回结果动态渲染侧边栏，并在路由层进行二次校验。

接口：
- GET /api/dynmenu/menus     获取当前用户的菜单树（按角色过滤）
- GET /api/dynmenu/routes    获取可访问路由的扁平列表（按钮级别权限码）

设计要点：
- 菜单数据存 DB，本演示用内存模拟
- 每个菜单节点含：id, parent_id, name, path, icon, permission_code, order
- 后端过滤：只返回用户角色具有访问权限的菜单
- 前端收到后动态 addRoute + 渲染侧边栏
- 按钮级权限：每个操作按钮有 permission_code，前端 v-if/hidden 控制
"""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/dynmenu", tags=["dynmenu"])

# ─── 菜单定义（模拟 DB 数据） ────────────────────────────────────────────────────

ALL_MENUS = [
    # 一级菜单
    {"id": 1,  "parent_id": 0,  "name": "首页",         "path": "/",               "icon": "HomeOutlined",      "type": "menu",   "permission": None,              "order": 1},
    {"id": 2,  "parent_id": 0,  "name": "系统管理",      "path": "/system",         "icon": "SettingOutlined",   "type": "menu",   "permission": "system:view",     "order": 10},
    {"id": 3,  "parent_id": 0,  "name": "业务功能",      "path": "/business",       "icon": "AppstoreOutlined",  "type": "menu",   "permission": None,              "order": 5},
    {"id": 4,  "parent_id": 0,  "name": "数据报表",      "path": "/report",         "icon": "BarChartOutlined",  "type": "menu",   "permission": "report:view",     "order": 8},

    # 二级：系统管理
    {"id": 11, "parent_id": 2,  "name": "用户管理",      "path": "/system/users",   "icon": "UserOutlined",      "type": "menu",   "permission": "user:list",       "order": 1},
    {"id": 12, "parent_id": 2,  "name": "角色管理",      "path": "/system/roles",   "icon": "TeamOutlined",      "type": "menu",   "permission": "role:list",       "order": 2},
    {"id": 13, "parent_id": 2,  "name": "菜单管理",      "path": "/system/menus",   "icon": "MenuOutlined",      "type": "menu",   "permission": "menu:list",       "order": 3},
    {"id": 14, "parent_id": 2,  "name": "操作日志",      "path": "/system/logs",    "icon": "FileTextOutlined",  "type": "menu",   "permission": "log:view",        "order": 4},

    # 二级：业务功能
    {"id": 21, "parent_id": 3,  "name": "订单管理",      "path": "/business/orders","icon": "OrderedListOutlined","type": "menu",  "permission": "order:list",      "order": 1},
    {"id": 22, "parent_id": 3,  "name": "商品管理",      "path": "/business/goods", "icon": "ShopOutlined",      "type": "menu",   "permission": "goods:list",      "order": 2},
    {"id": 23, "parent_id": 3,  "name": "库存管理",      "path": "/business/stock", "icon": "InboxOutlined",     "type": "menu",   "permission": "stock:view",      "order": 3},

    # 二级：数据报表
    {"id": 31, "parent_id": 4,  "name": "销售报表",      "path": "/report/sales",   "icon": "LineChartOutlined", "type": "menu",   "permission": "report:sales",    "order": 1},
    {"id": 32, "parent_id": 4,  "name": "用户分析",      "path": "/report/users",   "icon": "PieChartOutlined",  "type": "menu",   "permission": "report:users",    "order": 2},

    # 按钮级权限（type=button，不显示为菜单项）
    {"id": 101,"parent_id": 11, "name": "新建用户",      "path": None,              "icon": None,                "type": "button", "permission": "user:create",     "order": 1},
    {"id": 102,"parent_id": 11, "name": "编辑用户",      "path": None,              "icon": None,                "type": "button", "permission": "user:edit",       "order": 2},
    {"id": 103,"parent_id": 11, "name": "删除用户",      "path": None,              "icon": None,                "type": "button", "permission": "user:delete",     "order": 3},
    {"id": 104,"parent_id": 21, "name": "导出订单",      "path": None,              "icon": None,                "type": "button", "permission": "order:export",    "order": 1},
    {"id": 105,"parent_id": 21, "name": "审核订单",      "path": None,              "icon": None,                "type": "button", "permission": "order:audit",     "order": 2},
]

# 角色 → 权限码映射（模拟 DB）
ROLE_PERMISSIONS: dict[str, set[str]] = {
    "admin": {
        "system:view", "user:list", "user:create", "user:edit", "user:delete",
        "role:list", "menu:list", "log:view",
        "report:view", "report:sales", "report:users",
        "order:list", "order:export", "order:audit",
        "goods:list", "stock:view",
    },
    "manager": {
        "report:view", "report:sales",
        "order:list", "order:export",
        "goods:list",
    },
    "user": {
        "order:list",
    },
}


def _get_perms(roles: list[str]) -> set[str]:
    perms: set[str] = set()
    for r in roles:
        perms |= ROLE_PERMISSIONS.get(r, set())
    return perms


def _build_tree(menus: list[dict], parent_id: int = 0) -> list[dict]:
    children = [m for m in menus if m["parent_id"] == parent_id]
    children.sort(key=lambda x: x["order"])
    result = []
    for child in children:
        node = {**child}
        sub = _build_tree(menus, child["id"])
        if sub:
            node["children"] = sub
        result.append(node)
    return result


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/menus")
async def get_menus(
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """返回当前用户可访问的菜单树。"""
    perms = _get_perms(current.roles)

    # 过滤：无权限的菜单节点 + 其所有子孙都不返回
    visible_ids: set[int] = set()
    for m in ALL_MENUS:
        if m["permission"] is None or m["permission"] in perms:
            visible_ids.add(m["id"])

    # 父节点需要有至少一个可见子节点才显示（叶节点直接按 permission 判断）
    def is_visible(menu_id: int) -> bool:
        if menu_id not in visible_ids:
            return False
        children = [m for m in ALL_MENUS if m["parent_id"] == menu_id]
        if not children:
            return True  # 叶节点
        return any(is_visible(c["id"]) for c in children)

    filtered = [m for m in ALL_MENUS if is_visible(m["id"])]
    # 只返回 menu 类型给树渲染，button 单独返回
    menu_nodes = [m for m in filtered if m["type"] == "menu"]
    button_codes = [m["permission"] for m in filtered if m["type"] == "button" and m["permission"]]

    tree = _build_tree(menu_nodes)
    return {
        "menus": tree,
        "button_permissions": button_codes,
        "role": current.roles,
        "total_visible": len(menu_nodes),
        "total_buttons": len(button_codes),
    }


@router.get("/routes")
async def get_routes(
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """扁平路由列表（前端 addRoute 用）。"""
    perms = _get_perms(current.roles)
    routes = [
        {"path": m["path"], "name": m["name"], "permission": m["permission"]}
        for m in ALL_MENUS
        if m["type"] == "menu" and m["path"]
        and (m["permission"] is None or m["permission"] in perms)
    ]
    return {"routes": routes}


@router.get("/all-permissions")
async def all_permissions(
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """查看系统全部权限码（供展示对比）。"""
    return {
        "all_roles": list(ROLE_PERMISSIONS.keys()),
        "role_permissions": {k: sorted(v) for k, v in ROLE_PERMISSIONS.items()},
    }
