"""
Diff 对比查看器演示（Myers diff 算法）。

接口：
- POST /api/diffview/diff          对比两段文本，返回行级 diff 结果
- GET  /api/diffview/examples      获取预置示例对（代码、JSON、文章）
- POST /api/diffview/char-diff     字符级 diff（用于单行内差异高亮）

技术要点：
- Myers diff 算法：O((N+M)D) 时间，D=编辑距离
- 行级 diff：先按行分割，对行数组做 LCS/Myers
- 字符级 diff：在相似行内做字符级 diff，实现 word-level 高亮
- 输出格式：unified diff（+/-行）和 side-by-side（两列对比）
"""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/diffview", tags=["diffview"])


# ─── Myers diff（简化实现） ───────────────────────────────────────────────────

def _lcs_diff(old: list[str], new: list[str]) -> list[dict]:
    """
    使用动态规划 LCS 算法求行级 diff。
    返回每行的操作类型：equal / delete / insert
    """
    m, n = len(old), len(new)
    # dp[i][j] = LCS length of old[:i] and new[:j]
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(1, m + 1):
        for j in range(1, n + 1):
            if old[i - 1] == new[j - 1]:
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = max(dp[i - 1][j], dp[i][j - 1])

    # 回溯构造 diff
    result = []
    i, j = m, n
    while i > 0 or j > 0:
        if i > 0 and j > 0 and old[i - 1] == new[j - 1]:
            result.append({"type": "equal", "old_line": old[i - 1], "new_line": new[j - 1],
                           "old_no": i, "new_no": j})
            i -= 1; j -= 1
        elif j > 0 and (i == 0 or dp[i][j - 1] >= dp[i - 1][j]):
            result.append({"type": "insert", "old_line": None, "new_line": new[j - 1],
                           "old_no": None, "new_no": j})
            j -= 1
        else:
            result.append({"type": "delete", "old_line": old[i - 1], "new_line": None,
                           "old_no": i, "new_no": None})
            i -= 1

    result.reverse()
    return result


def _char_diff(old_str: str, new_str: str) -> dict:
    """字符级 diff，返回带标记的 HTML 字符串。"""
    old_chars = list(old_str)
    new_chars = list(new_str)
    segments = _lcs_diff(old_chars, new_chars)

    old_html, new_html = [], []
    for seg in segments:
        if seg["type"] == "equal":
            c = seg["old_line"]
            old_html.append(c)
            new_html.append(c)
        elif seg["type"] == "delete":
            old_html.append(f'<del>{seg["old_line"]}</del>')
        elif seg["type"] == "insert":
            new_html.append(f'<ins>{seg["new_line"]}</ins>')

    return {
        "old_html": "".join(old_html),
        "new_html": "".join(new_html),
    }


def _summarize(diff: list[dict]) -> dict:
    added = sum(1 for d in diff if d["type"] == "insert")
    removed = sum(1 for d in diff if d["type"] == "delete")
    equal = sum(1 for d in diff if d["type"] == "equal")
    return {
        "added": added,
        "removed": removed,
        "unchanged": equal,
        "changed": added + removed,
        "total_old": removed + equal,
        "total_new": added + equal,
    }


# ─── 预置示例 ─────────────────────────────────────────────────────────────────

EXAMPLES = {
    "code_refactor": {
        "label": "代码重构：函数提取",
        "old": """\
def process_order(order_id, user_id):
    # 查询订单
    order = db.query(f"SELECT * FROM orders WHERE id={order_id}")
    if not order:
        return None
    # 验证用户
    if order['user_id'] != user_id:
        raise PermissionError("无权访问")
    # 计算折扣
    discount = 0
    if order['amount'] > 1000:
        discount = order['amount'] * 0.1
    elif order['amount'] > 500:
        discount = order['amount'] * 0.05
    # 更新状态
    db.execute(f"UPDATE orders SET status='paid', discount={discount} WHERE id={order_id}")
    return order['amount'] - discount
""",
        "new": """\
def get_order_or_raise(order_id, user_id):
    order = Order.get(order_id)
    if not order:
        raise NotFoundError(f"订单 {order_id} 不存在")
    if order.user_id != user_id:
        raise PermissionError("无权访问")
    return order

def calc_discount(amount: float) -> float:
    if amount > 1000:
        return amount * 0.1
    if amount > 500:
        return amount * 0.05
    return 0.0

def process_order(order_id: int, user_id: int) -> float:
    order = get_order_or_raise(order_id, user_id)
    discount = calc_discount(order.amount)
    order.update(status="paid", discount=discount)
    return order.amount - discount
""",
    },
    "config_change": {
        "label": "配置文件变更",
        "old": """\
server:
  host: 0.0.0.0
  port: 8080
  workers: 2
  debug: true

database:
  url: sqlite:///dev.db
  pool_size: 5

redis:
  host: localhost
  port: 6379
""",
        "new": """\
server:
  host: 0.0.0.0
  port: 9002
  workers: 4
  debug: false
  timeout: 30

database:
  url: postgresql+asyncpg://user:pass@db:5432/prod
  pool_size: 20
  max_overflow: 10

redis:
  host: redis-cluster
  port: 6379
  password: ${REDIS_PASSWORD}
  cluster_mode: true
""",
    },
    "api_response": {
        "label": "API 响应结构演进",
        "old": """\
{
  "code": 0,
  "data": {
    "id": 1,
    "name": "张三",
    "age": 25,
    "email": "zhangsan@example.com"
  },
  "message": "success"
}
""",
        "new": """\
{
  "code": 0,
  "data": {
    "id": 1,
    "username": "zhangsan",
    "display_name": "张三",
    "age": 25,
    "email": "zhangsan@example.com",
    "avatar_url": "https://cdn.example.com/avatars/1.jpg",
    "created_at": "2026-01-01T00:00:00Z",
    "roles": ["user"]
  },
  "message": "success",
  "request_id": "req-abc-123"
}
""",
    },
}

# ─── Schemas ─────────────────────────────────────────────────────────────────

class DiffIn(BaseModel):
    old_text: str
    new_text: str
    context_lines: int = 3   # 上下文行数（unified diff 风格）


class CharDiffIn(BaseModel):
    old_line: str
    new_line: str


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.post("/diff")
async def diff_texts(
    payload: DiffIn,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """行级 diff。"""
    old_lines = payload.old_text.splitlines()
    new_lines = payload.new_text.splitlines()

    raw_diff = _lcs_diff(old_lines, new_lines)

    # 加入上下文折叠信息（连续 equal 超过 context_lines*2+1 行时折叠）
    ctx = payload.context_lines
    result_lines = []
    for i, seg in enumerate(raw_diff):
        seg = dict(seg)
        seg["index"] = i
        # 判断此 equal 行是否应显示（在 changed 行附近）
        if seg["type"] == "equal":
            near_change = any(
                raw_diff[j]["type"] != "equal"
                for j in range(max(0, i - ctx), min(len(raw_diff), i + ctx + 1))
            )
            seg["visible"] = near_change
        else:
            seg["visible"] = True
        result_lines.append(seg)

    summary = _summarize(raw_diff)
    return {
        "diff": result_lines,
        "summary": summary,
        "old_lines": len(old_lines),
        "new_lines": len(new_lines),
    }


@router.post("/char-diff")
async def char_diff(
    payload: CharDiffIn,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """字符级 diff（用于行内差异高亮）。"""
    return _char_diff(payload.old_line, payload.new_line)


@router.get("/examples")
async def get_examples(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {
        "examples": [
            {"key": k, "label": v["label"]}
            for k, v in EXAMPLES.items()
        ]
    }


@router.get("/examples/{key}")
async def get_example(
    key: str,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    ex = EXAMPLES.get(key)
    if not ex:
        from fastapi import HTTPException
        raise HTTPException(404, f"示例 {key} 不存在")
    return {"key": key, "label": ex["label"], "old": ex["old"], "new": ex["new"]}
