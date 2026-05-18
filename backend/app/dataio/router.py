"""
数据导入导出演示。

接口：
- GET  /api/dataio/export/csv        导出 CSV（流式响应）
- GET  /api/dataio/export/json       导出 JSON
- POST /api/dataio/import/csv        上传 CSV 解析（multipart）
- POST /api/dataio/import/json       上传 JSON 解析
- GET  /api/dataio/template          下载 CSV 模板

设计要点：
- CSV 使用 Python csv 模块，StreamingResponse 避免大文件占内存
- 导入时逐行校验，返回成功行数 + 错误行明细
- 演示数据：员工信息表（id, name, dept, salary, hire_date）
"""
from __future__ import annotations

import csv
import io
import json
from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/dataio", tags=["dataio"])

# ─── 模拟数据 ─────────────────────────────────────────────────────────────────

DEPARTMENTS = ["研发部", "产品部", "运营部", "市场部", "人事部", "财务部"]
NAMES = [
    "张伟", "李娜", "王芳", "刘洋", "陈静", "杨磊", "赵霞", "黄涛",
    "周鹏", "吴雪", "徐明", "孙丽", "朱强", "胡燕", "林峰", "何梅",
    "郭辉", "高宁", "马超", "罗华", "梁军", "谢敏", "宋阳", "唐波",
    "韩冰", "曹莉", "邓红", "彭岩", "蒋勇", "苏琳",
]

_DEMO_ROWS: list[dict] = [
    {
        "id": i + 1,
        "name": NAMES[i % len(NAMES)],
        "dept": DEPARTMENTS[i % len(DEPARTMENTS)],
        "salary": 8000 + (i * 1234) % 20000,
        "hire_date": f"2020-{(i % 12) + 1:02d}-{(i % 28) + 1:02d}",
        "email": f"user{i+1}@example.com",
    }
    for i in range(100)
]

FIELDS = ["id", "name", "dept", "salary", "hire_date", "email"]


# ─── 校验函数 ─────────────────────────────────────────────────────────────────

def _validate_row(row: dict, line_no: int) -> list[str]:
    errors = []
    if not row.get("name", "").strip():
        errors.append(f"第{line_no}行：name 为空")
    if row.get("dept") not in DEPARTMENTS:
        errors.append(f"第{line_no}行：dept '{row.get('dept')}' 非法（可选：{'/'.join(DEPARTMENTS)}）")
    try:
        salary = float(row.get("salary", 0))
        if salary < 0 or salary > 1_000_000:
            errors.append(f"第{line_no}行：salary 超出范围（0~1,000,000）")
    except (ValueError, TypeError):
        errors.append(f"第{line_no}行：salary 不是数字")
    hire = row.get("hire_date", "")
    try:
        datetime.strptime(hire, "%Y-%m-%d")
    except ValueError:
        errors.append(f"第{line_no}行：hire_date '{hire}' 格式应为 YYYY-MM-DD")
    return errors


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.get("/template")
async def download_template(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> StreamingResponse:
    """下载 CSV 模板（含表头 + 一行示例）。"""
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=FIELDS)
    writer.writeheader()
    writer.writerow({"id": "", "name": "张三", "dept": "研发部", "salary": "12000",
                     "hire_date": "2024-01-15", "email": "zhangsan@example.com"})
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue().encode("utf-8-sig")]),  # utf-8-sig 让 Excel 正确识别中文
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=employee_template.csv"},
    )


@router.get("/export/csv")
async def export_csv(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> StreamingResponse:
    """流式导出全部数据为 CSV。"""
    def _gen():
        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=FIELDS)
        writer.writeheader()
        yield output.getvalue().encode("utf-8-sig")
        for row in _DEMO_ROWS:
            output.seek(0); output.truncate()
            writer.writerow(row)
            yield output.getvalue().encode("utf-8-sig")

    return StreamingResponse(
        _gen(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=employees.csv"},
    )


@router.get("/export/json")
async def export_json(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> StreamingResponse:
    """导出 JSON（演示 streaming JSON）。"""
    def _gen():
        yield b'{"total":' + str(len(_DEMO_ROWS)).encode() + b',"data":[\n'
        for i, row in enumerate(_DEMO_ROWS):
            sep = b",\n" if i < len(_DEMO_ROWS) - 1 else b"\n"
            yield json.dumps(row, ensure_ascii=False).encode() + sep
        yield b"]}"

    return StreamingResponse(
        _gen(),
        media_type="application/json",
        headers={"Content-Disposition": "attachment; filename=employees.json"},
    )


@router.post("/import/csv")
async def import_csv(
    file: UploadFile = File(...),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """上传 CSV，逐行校验，返回解析结果。"""
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(400, "请上传 .csv 文件")

    content = await file.read()
    # 自动检测 BOM（Excel 导出的 CSV 通常有 utf-8-sig）
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("gbk", errors="replace")

    reader = csv.DictReader(io.StringIO(text))
    success_rows = []
    errors = []
    for i, row in enumerate(reader, start=2):
        row_errors = _validate_row(row, i)
        if row_errors:
            errors.extend(row_errors)
        else:
            success_rows.append({
                "name": row.get("name", "").strip(),
                "dept": row.get("dept", "").strip(),
                "salary": float(row.get("salary", 0)),
                "hire_date": row.get("hire_date", "").strip(),
                "email": row.get("email", "").strip(),
            })

    return {
        "total": len(success_rows) + len(errors),
        "success": len(success_rows),
        "error_count": len(errors),
        "errors": errors[:20],  # 最多返回 20 条错误
        "preview": success_rows[:5],  # 预览前 5 条成功行
        "message": f"导入完成：{len(success_rows)} 条成功，{len(errors)} 条失败",
    }


@router.post("/import/json")
async def import_json(
    file: UploadFile = File(...),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """上传 JSON 文件解析（支持数组或 {data:[...]} 格式）。"""
    if not file.filename.lower().endswith(".json"):
        raise HTTPException(400, "请上传 .json 文件")
    content = await file.read()
    try:
        data = json.loads(content)
    except json.JSONDecodeError as e:
        raise HTTPException(400, f"JSON 格式错误：{e}")

    rows = data if isinstance(data, list) else data.get("data", [])
    if not isinstance(rows, list):
        raise HTTPException(400, "JSON 应为数组或包含 data 字段的对象")

    success_rows = []
    errors = []
    for i, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            errors.append(f"第{i}行不是对象"); continue
        row_errors = _validate_row(row, i)
        if row_errors:
            errors.extend(row_errors)
        else:
            success_rows.append(row)

    return {
        "total": len(rows),
        "success": len(success_rows),
        "error_count": len(errors),
        "errors": errors[:20],
        "preview": success_rows[:5],
        "message": f"导入完成：{len(success_rows)} 条成功，{len(errors)} 条失败",
    }
