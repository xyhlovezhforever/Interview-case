"""
电商购物车演示。

技术要点：
- 本地缓存优先（localStorage）+ 服务端同步
- 登录合并策略：未登录本地购物车 vs 已登录服务器购物车
- 商品库存校验（加购时实时校验）
- 购物车总价/数量计算

接口：
- GET    /api/cart/products          商品列表（带库存）
- GET    /api/cart                   获取当前用户购物车
- POST   /api/cart/add               加购（含库存校验）
- PUT    /api/cart/update/{item_id}  更新数量
- DELETE /api/cart/remove/{item_id}  删除某行
- POST   /api/cart/merge             合并本地购物车到服务端（登录后调用）
- DELETE /api/cart/clear             清空购物车
"""
from __future__ import annotations

import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/cart", tags=["cart"])

# ─── 商品目录（内存，演示用） ───────────────────────────────────────────────────

PRODUCTS = [
    {"id": 1, "name": "机械键盘 Cherry MX Red", "price": 599.0, "stock": 50, "img": "⌨️"},
    {"id": 2, "name": "27寸 2K 显示器",         "price": 1299.0,"stock": 20, "img": "🖥️"},
    {"id": 3, "name": "人体工学椅 Elite",        "price": 2899.0,"stock": 8,  "img": "🪑"},
    {"id": 4, "name": "无线降噪耳机",            "price": 899.0, "stock": 30, "img": "🎧"},
    {"id": 5, "name": "USB-C 100W 充电器",       "price": 199.0, "stock": 100,"img": "🔌"},
    {"id": 6, "name": "便携式固态硬盘 1TB",      "price": 449.0, "stock": 40, "img": "💾"},
]

PRODUCT_MAP = {p["id"]: p for p in PRODUCTS}


def _cart_key(user_id: int) -> str:
    return f"cart:user:{user_id}"


# ─── 购物车操作 ───────────────────────────────────────────────────────────────

async def _get_cart(redis, user_id: int) -> list[dict]:
    raw = await redis.get(_cart_key(user_id))
    return json.loads(raw) if raw else []


async def _save_cart(redis, user_id: int, items: list[dict]) -> None:
    await redis.set(_cart_key(user_id), json.dumps(items))


def _recalc(items: list[dict]) -> dict:
    total_qty = sum(i["quantity"] for i in items)
    total_price = sum(i["quantity"] * i["price"] for i in items)
    return {"items": items, "total_qty": total_qty, "total_price": round(total_price, 2)}


# ─── Schemas ─────────────────────────────────────────────────────────────────

class AddIn(BaseModel):
    product_id: int
    quantity: int = 1


class UpdateIn(BaseModel):
    quantity: int


class MergeIn(BaseModel):
    local_items: list[dict]  # [{product_id, quantity}, ...]


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/products")
async def list_products(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {"products": PRODUCTS}


@router.get("")
async def get_cart(
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    redis = get_redis()
    items = await _get_cart(redis, current.id)
    # 实时填充最新价格和库存（防止价格过时）
    enriched = []
    for item in items:
        p = PRODUCT_MAP.get(item["product_id"])
        if p:
            enriched.append({**item, "price": p["price"], "stock": p["stock"],
                              "name": p["name"], "img": p["img"]})
    return _recalc(enriched)


@router.post("/add")
async def add_to_cart(
    payload: AddIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    product = PRODUCT_MAP.get(payload.product_id)
    if not product:
        raise HTTPException(404, f"商品 {payload.product_id} 不存在")
    if payload.quantity <= 0:
        raise HTTPException(400, "数量须 > 0")

    redis = get_redis()
    items = await _get_cart(redis, current.id)

    # 合并同商品
    for item in items:
        if item["product_id"] == payload.product_id:
            new_qty = item["quantity"] + payload.quantity
            if new_qty > product["stock"]:
                raise HTTPException(400, f"库存不足，当前库存 {product['stock']} 件")
            item["quantity"] = new_qty
            break
    else:
        if payload.quantity > product["stock"]:
            raise HTTPException(400, f"库存不足，当前库存 {product['stock']} 件")
        items.append({
            "item_id": f"{current.id}_{payload.product_id}",
            "product_id": payload.product_id,
            "name": product["name"],
            "price": product["price"],
            "stock": product["stock"],
            "img": product["img"],
            "quantity": payload.quantity,
        })

    await _save_cart(redis, current.id, items)
    return _recalc(items)


@router.put("/update/{item_id}")
async def update_item(
    payload: UpdateIn,
    item_id: str = Path(...),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    if payload.quantity <= 0:
        raise HTTPException(400, "数量须 > 0，删除请用 remove 接口")
    redis = get_redis()
    items = await _get_cart(redis, current.id)
    for item in items:
        if item["item_id"] == item_id:
            product = PRODUCT_MAP.get(item["product_id"])
            if product and payload.quantity > product["stock"]:
                raise HTTPException(400, f"库存不足（{product['stock']} 件）")
            item["quantity"] = payload.quantity
            await _save_cart(redis, current.id, items)
            return _recalc(items)
    raise HTTPException(404, "购物车中未找到该商品")


@router.delete("/remove/{item_id}")
async def remove_item(
    item_id: str = Path(...),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    items = await _get_cart(redis, current.id)
    new_items = [i for i in items if i["item_id"] != item_id]
    if len(new_items) == len(items):
        raise HTTPException(404, "购物车中未找到该商品")
    await _save_cart(redis, current.id, new_items)
    return _recalc(new_items)


@router.post("/merge")
async def merge_cart(
    payload: MergeIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """
    登录后合并策略：
    本地购物车 + 服务端购物车 → 相同商品取最大数量（不超库存），不同商品累加。
    """
    redis = get_redis()
    server_items = await _get_cart(redis, current.id)
    server_map: dict[int, dict] = {i["product_id"]: i for i in server_items}

    for local in payload.local_items:
        pid = local.get("product_id")
        qty = local.get("quantity", 1)
        product = PRODUCT_MAP.get(pid)
        if not product:
            continue
        if pid in server_map:
            # 取较大值，但不超库存
            server_map[pid]["quantity"] = min(
                max(server_map[pid]["quantity"], qty),
                product["stock"]
            )
        else:
            server_map[pid] = {
                "item_id": f"{current.id}_{pid}",
                "product_id": pid,
                "name": product["name"],
                "price": product["price"],
                "stock": product["stock"],
                "img": product["img"],
                "quantity": min(qty, product["stock"]),
            }

    merged = list(server_map.values())
    await _save_cart(redis, current.id, merged)
    return {**_recalc(merged), "merged_count": len(payload.local_items)}


@router.delete("/clear")
async def clear_cart(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    await redis.delete(_cart_key(current.id))
    return {"message": "购物车已清空", "total_qty": 0, "total_price": 0, "items": []}
