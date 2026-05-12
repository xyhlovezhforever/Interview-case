"""低代码表单 schema 的 CRUD。"""
import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.deps import CurrentUser, require_permission
from app.lowcode.models import FormSchema

router = APIRouter(prefix="/api/lowcode", tags=["lowcode"])


class SchemaIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    form_schema: dict = Field(default_factory=dict)


class SchemaOut(BaseModel):
    id: int
    name: str
    form_schema: dict
    owner_id: int
    created_at: str
    updated_at: str


def _to_out(row: FormSchema) -> SchemaOut:
    return SchemaOut(
        id=row.id,
        name=row.name,
        form_schema=json.loads(row.schema_json) if row.schema_json else {},
        owner_id=row.owner_id,
        created_at=row.created_at.isoformat(),
        updated_at=row.updated_at.isoformat(),
    )


@router.get("/schemas", response_model=list[SchemaOut])
async def list_schemas(
    current: Annotated[CurrentUser, Depends(require_permission("lowcode:edit"))],
    session: Annotated[AsyncSession, Depends(get_session)],
):
    rows = (await session.execute(select(FormSchema).order_by(FormSchema.updated_at.desc()))).scalars().all()
    return [_to_out(r) for r in rows]


@router.post("/schemas", response_model=SchemaOut)
async def create_schema(
    payload: SchemaIn,
    current: Annotated[CurrentUser, Depends(require_permission("lowcode:edit"))],
    session: Annotated[AsyncSession, Depends(get_session)],
):
    row = FormSchema(name=payload.name, schema_json=json.dumps(payload.form_schema, ensure_ascii=False), owner_id=current.id)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return _to_out(row)


@router.put("/schemas/{schema_id}", response_model=SchemaOut)
async def update_schema(
    schema_id: int,
    payload: SchemaIn,
    current: Annotated[CurrentUser, Depends(require_permission("lowcode:edit"))],
    session: Annotated[AsyncSession, Depends(get_session)],
):
    row = (await session.execute(select(FormSchema).where(FormSchema.id == schema_id))).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "schema 不存在")
    row.name = payload.name
    row.schema_json = json.dumps(payload.form_schema, ensure_ascii=False)
    await session.commit()
    await session.refresh(row)
    return _to_out(row)


@router.delete("/schemas/{schema_id}", status_code=204)
async def delete_schema(
    schema_id: int,
    _current: Annotated[CurrentUser, Depends(require_permission("lowcode:edit"))],
    session: Annotated[AsyncSession, Depends(get_session)],
):
    row = (await session.execute(select(FormSchema).where(FormSchema.id == schema_id))).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "schema 不存在")
    await session.delete(row)
    await session.commit()
