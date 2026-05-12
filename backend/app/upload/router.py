"""
文件上传场景：分片上传 + 断点续传 + 秒传（MD5 去重）。

流程：
1. POST /init        前端先报告文件 MD5 + 大小 + 分片数，服务端判断是否秒传
2. POST /chunk       上传单个分片（binary），服务端记录已收分片
3. POST /merge       所有分片上传完，触发合并
4. GET  /progress    查询上传进度（已收到哪些分片）
"""
from __future__ import annotations

import hashlib
import os
import shutil
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/upload", tags=["upload"])

UPLOAD_DIR = Path("./uploads")
UPLOAD_DIR.mkdir(exist_ok=True)
CHUNK_DIR = UPLOAD_DIR / "chunks"
CHUNK_DIR.mkdir(exist_ok=True)
DONE_DIR = UPLOAD_DIR / "done"
DONE_DIR.mkdir(exist_ok=True)

MAX_FILE_SIZE = 100 * 1024 * 1024  # 100 MB 演示上限


class InitIn(BaseModel):
    filename: str
    file_md5: str          # 整文件 MD5，用于秒传校验
    file_size: int         # 字节数
    total_chunks: int      # 分片总数（前端按固定大小切，比如 2MB/片）
    chunk_size: int = 2 * 1024 * 1024


@router.post("/init")
async def init_upload(
    payload: InitIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """
    秒传判断 + 初始化上传任务。
    - 如果 MD5 已存在 → 直接返回已有文件路径（秒传）
    - 否则 → 返回 upload_id，前端按分片顺序上传
    """
    if payload.file_size > MAX_FILE_SIZE:
        raise HTTPException(400, f"文件超过 {MAX_FILE_SIZE // 1024 // 1024}MB 限制")

    # 秒传：用 MD5 作 key 查已完成文件
    done_path = DONE_DIR / payload.file_md5
    if done_path.exists():
        return {
            "status": "instant",           # 秒传成功
            "upload_id": payload.file_md5,
            "url": f"/uploads/done/{payload.file_md5}",
            "message": "文件已存在（秒传）",
        }

    upload_id = payload.file_md5  # 用 MD5 作 upload_id，确保幂等

    # 在 Redis 里存上传元信息
    redis = get_redis()
    meta_key = f"upload:meta:{upload_id}"
    await redis.hset(meta_key, mapping={
        "filename": payload.filename,
        "file_md5": payload.file_md5,
        "file_size": payload.file_size,
        "total_chunks": payload.total_chunks,
        "chunk_size": payload.chunk_size,
        "user_id": current.id,
    })
    await redis.expire(meta_key, 24 * 3600)  # 24h 过期，未完成视为放弃

    # 查已上传的分片（断点续传：前端重连时可以跳过已上传的片）
    uploaded_key = f"upload:chunks:{upload_id}"
    uploaded = await redis.smembers(uploaded_key)
    uploaded_indices = sorted(int(x) for x in uploaded)

    # 为每个分片建临时目录
    chunk_subdir = CHUNK_DIR / upload_id
    chunk_subdir.mkdir(exist_ok=True)

    return {
        "status": "new" if not uploaded_indices else "resume",
        "upload_id": upload_id,
        "total_chunks": payload.total_chunks,
        "uploaded_chunks": uploaded_indices,  # 已上传的分片索引，前端跳过这些
        "message": f"已上传 {len(uploaded_indices)}/{payload.total_chunks} 片，可断点续传",
    }


@router.post("/chunk")
async def upload_chunk(
    upload_id: str = Form(...),
    chunk_index: int = Form(...),
    chunk_md5: str = Form(...),      # 单片 MD5，用于完整性校验
    chunk: UploadFile = File(...),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """接收单个分片，校验 MD5 后存到临时目录。"""
    redis = get_redis()
    meta_key = f"upload:meta:{upload_id}"
    meta = await redis.hgetall(meta_key)
    if not meta:
        raise HTTPException(404, "上传任务不存在或已过期")

    data = await chunk.read()

    # 校验分片 MD5（防止网络传输中数据损坏）
    actual_md5 = hashlib.md5(data).hexdigest()
    if actual_md5 != chunk_md5:
        raise HTTPException(400, f"分片 {chunk_index} MD5 校验失败，请重传")

    # 写到临时文件
    chunk_path = CHUNK_DIR / upload_id / f"{chunk_index:05d}"
    chunk_path.write_bytes(data)

    # 记录已完成分片
    uploaded_key = f"upload:chunks:{upload_id}"
    await redis.sadd(uploaded_key, str(chunk_index))
    await redis.expire(uploaded_key, 24 * 3600)

    total = int(meta.get("total_chunks", 1))
    uploaded_count = await redis.scard(uploaded_key)

    return {
        "chunk_index": chunk_index,
        "uploaded": uploaded_count,
        "total": total,
        "progress": round(uploaded_count / total * 100, 1),
    }


@router.post("/merge")
async def merge_chunks(
    upload_id: str = Form(...),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """所有分片上传完毕后，合并成完整文件并校验整体 MD5。"""
    redis = get_redis()
    meta_key = f"upload:meta:{upload_id}"
    meta = await redis.hgetall(meta_key)
    if not meta:
        raise HTTPException(404, "上传任务不存在")

    total_chunks = int(meta["total_chunks"])
    uploaded_key = f"upload:chunks:{upload_id}"
    uploaded_count = await redis.scard(uploaded_key)

    if uploaded_count < total_chunks:
        missing = total_chunks - uploaded_count
        raise HTTPException(400, f"还缺 {missing} 个分片，无法合并")

    chunk_subdir = CHUNK_DIR / upload_id
    output_path = DONE_DIR / upload_id

    # 按序合并
    hasher = hashlib.md5()
    with output_path.open("wb") as out:
        for i in range(total_chunks):
            p = chunk_subdir / f"{i:05d}"
            if not p.exists():
                raise HTTPException(500, f"分片 {i} 文件丢失")
            data = p.read_bytes()
            out.write(data)
            hasher.update(data)

    actual_md5 = hasher.hexdigest()
    if actual_md5 != meta["file_md5"]:
        output_path.unlink(missing_ok=True)
        raise HTTPException(400, f"合并后整体 MD5 不匹配，文件损坏，请重新上传")

    # 清理临时分片
    shutil.rmtree(chunk_subdir, ignore_errors=True)
    await redis.delete(meta_key, uploaded_key)

    return {
        "status": "done",
        "upload_id": upload_id,
        "filename": meta["filename"],
        "file_size": meta["file_size"],
        "url": f"/uploads/done/{upload_id}",
        "message": "合并成功，MD5 校验通过",
    }


@router.get("/progress/{upload_id}")
async def get_progress(
    upload_id: str,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    redis = get_redis()
    meta = await redis.hgetall(f"upload:meta:{upload_id}")
    if not meta:
        # 查已完成文件
        if (DONE_DIR / upload_id).exists():
            return {"status": "done", "progress": 100}
        raise HTTPException(404, "任务不存在")

    total = int(meta["total_chunks"])
    uploaded = await redis.scard(f"upload:chunks:{upload_id}")
    indices = sorted(int(x) for x in await redis.smembers(f"upload:chunks:{upload_id}"))

    return {
        "status": "uploading",
        "upload_id": upload_id,
        "filename": meta["filename"],
        "total_chunks": total,
        "uploaded_chunks": indices,
        "progress": round(uploaded / total * 100, 1),
    }
