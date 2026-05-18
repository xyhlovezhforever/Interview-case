"""
分布式任务队列演示。

模拟 Celery 风格的任务调度 + SSE 进度推送。

接口：
- POST /api/taskqueue/submit        提交任务，返回 task_id
- GET  /api/taskqueue/status/{id}   查询任务状态
- GET  /api/taskqueue/list          任务列表（最近 20 条）
- GET  /api/taskqueue/stream        SSE 实时推送任务事件
- POST /api/taskqueue/cancel/{id}   取消待运行任务
- POST /api/taskqueue/reset         清空所有任务（演示用）

设计要点：
- 任务状态机：pending → running → success | failed | cancelled
- 用 asyncio.Task 模拟 worker（生产用 Celery/ARQ/Redis Stream）
- 进度更新通过 asyncio.Queue 推给所有 SSE 订阅者
- task_id 用 UUID4，存内存 dict（生产存 Redis / DB）
"""
from __future__ import annotations

import asyncio
import json
import random
import uuid
from datetime import datetime
from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/taskqueue", tags=["taskqueue"])


# ─── Task 状态机 ─────────────────────────────────────────────────────────────

class TaskStatus(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    SUCCESS = "success"
    FAILED = "failed"
    CANCELLED = "cancelled"


class TaskType(str, Enum):
    DATA_EXPORT = "data_export"       # 数据导出（模拟 30s）
    SEND_EMAIL = "send_email"         # 批量邮件（模拟 15s）
    IMAGE_PROCESS = "image_process"   # 图片处理（模拟 20s）
    REPORT_GEN = "report_gen"         # 报表生成（模拟 45s）


TASK_DURATIONS: dict[TaskType, int] = {
    TaskType.DATA_EXPORT: 12,
    TaskType.SEND_EMAIL: 8,
    TaskType.IMAGE_PROCESS: 10,
    TaskType.REPORT_GEN: 18,
}

TASK_STEPS: dict[TaskType, list[str]] = {
    TaskType.DATA_EXPORT: ["查询数据库", "序列化数据", "压缩文件", "写入 OSS", "生成下载链接"],
    TaskType.SEND_EMAIL: ["拉取用户列表", "渲染邮件模板", "连接 SMTP", "批量发送", "记录发送结果"],
    TaskType.IMAGE_PROCESS: ["读取原图", "调整分辨率", "应用滤镜", "压缩编码", "写入存储"],
    TaskType.REPORT_GEN: ["聚合数据", "执行 SQL 统计", "构建 Excel 数据", "写入文件", "发送通知"],
}


class Task:
    def __init__(self, task_type: TaskType, params: dict, user_id: int) -> None:
        self.id = str(uuid.uuid4())[:8]  # 演示用短 ID
        self.task_type = task_type
        self.params = params
        self.user_id = user_id
        self.status = TaskStatus.PENDING
        self.progress = 0
        self.current_step = ""
        self.result: str | None = None
        self.error: str | None = None
        self.created_at = datetime.utcnow().isoformat()
        self.started_at: str | None = None
        self.finished_at: str | None = None
        self._asyncio_task: asyncio.Task | None = None

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "task_type": self.task_type,
            "status": self.status,
            "progress": self.progress,
            "current_step": self.current_step,
            "result": self.result,
            "error": self.error,
            "created_at": self.created_at,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "user_id": self.user_id,
        }


# ─── 内存存储 + SSE 广播 ─────────────────────────────────────────────────────

_tasks: dict[str, Task] = {}
_sse_queues: list[asyncio.Queue] = []


async def _broadcast(event: dict) -> None:
    for q in _sse_queues:
        await q.put(event)


# ─── Worker ─────────────────────────────────────────────────────────────────

async def _run_task(task: Task) -> None:
    """模拟任务执行：分步骤，每步随机耗时，按概率失败。"""
    task.status = TaskStatus.RUNNING
    task.started_at = datetime.utcnow().isoformat()
    steps = TASK_STEPS[task.task_type]
    total_steps = len(steps)
    total_duration = TASK_DURATIONS[task.task_type]

    await _broadcast({"event": "task_update", "task": task.to_dict()})

    for i, step in enumerate(steps):
        if task.status == TaskStatus.CANCELLED:
            return

        task.current_step = step
        task.progress = int(i / total_steps * 100)
        await _broadcast({"event": "task_update", "task": task.to_dict()})

        # 每步随机耗时
        step_duration = total_duration / total_steps * random.uniform(0.6, 1.4)
        await asyncio.sleep(step_duration)

        # 最后一步前有概率失败（10%）
        if i == total_steps - 2 and random.random() < 0.10:
            task.status = TaskStatus.FAILED
            task.error = f"第 {i+1} 步「{step}」执行失败：连接超时"
            task.progress = int(i / total_steps * 100)
            task.finished_at = datetime.utcnow().isoformat()
            await _broadcast({"event": "task_update", "task": task.to_dict()})
            return

    task.status = TaskStatus.SUCCESS
    task.progress = 100
    task.current_step = "完成"
    task.result = f"任务 {task.id} 成功，输出文件: result_{task.id}.zip"
    task.finished_at = datetime.utcnow().isoformat()
    await _broadcast({"event": "task_update", "task": task.to_dict()})


# ─── Schemas ─────────────────────────────────────────────────────────────────

class SubmitIn(BaseModel):
    task_type: TaskType
    params: dict = {}


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.post("/submit")
async def submit_task(
    payload: SubmitIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """提交任务，立即入队，异步执行。"""
    task = Task(payload.task_type, payload.params, current.id)
    _tasks[task.id] = task
    await _broadcast({"event": "task_created", "task": task.to_dict()})

    # 启动异步 worker（演示：直接 asyncio.create_task）
    asyncio_task = asyncio.create_task(_run_task(task))
    task._asyncio_task = asyncio_task

    return {"task_id": task.id, "message": "任务已提交"}


@router.get("/status/{task_id}")
async def get_status(
    task_id: str,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    task = _tasks.get(task_id)
    if not task:
        raise HTTPException(404, f"任务 {task_id} 不存在")
    return task.to_dict()


@router.get("/list")
async def list_tasks(
    limit: int = Query(20, ge=1, le=50),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    recent = sorted(_tasks.values(), key=lambda t: t.created_at, reverse=True)[:limit]
    return {"tasks": [t.to_dict() for t in recent], "total": len(_tasks)}


@router.post("/cancel/{task_id}")
async def cancel_task(
    task_id: str,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    task = _tasks.get(task_id)
    if not task:
        raise HTTPException(404, "任务不存在")
    if task.status not in (TaskStatus.PENDING, TaskStatus.RUNNING):
        raise HTTPException(400, f"任务已结束（{task.status}），无法取消")
    task.status = TaskStatus.CANCELLED
    task.finished_at = datetime.utcnow().isoformat()
    if task._asyncio_task and not task._asyncio_task.done():
        task._asyncio_task.cancel()
    await _broadcast({"event": "task_update", "task": task.to_dict()})
    return {"message": f"任务 {task_id} 已取消"}


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    # 取消所有运行中的 asyncio task
    for t in _tasks.values():
        if t._asyncio_task and not t._asyncio_task.done():
            t._asyncio_task.cancel()
    _tasks.clear()
    await _broadcast({"event": "reset"})
    return {"message": "任务列表已清空"}


@router.get("/stream")
async def task_stream(
    token: str = Query(...),
) -> StreamingResponse:
    """SSE：实时推送所有任务事件（创建、更新、完成）。"""
    from app.core.config import settings
    from jose import jwt as jose_jwt
    try:
        jose_jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except Exception:
        async def _err():
            yield 'event: error\ndata: {"detail":"invalid token"}\n\n'
        return StreamingResponse(_err(), media_type="text/event-stream")

    q: asyncio.Queue = asyncio.Queue()
    _sse_queues.append(q)

    async def _gen():
        # 先推当前所有任务快照
        snapshot = [t.to_dict() for t in sorted(_tasks.values(), key=lambda t: t.created_at, reverse=True)[:20]]
        yield f"data: {json.dumps({'event': 'snapshot', 'tasks': snapshot})}\n\n"
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=30)
                    yield f"data: {json.dumps(msg)}\n\n"
                except asyncio.TimeoutError:
                    yield "data: {\"event\":\"heartbeat\"}\n\n"
        finally:
            if q in _sse_queues:
                _sse_queues.remove(q)

    return StreamingResponse(_gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
