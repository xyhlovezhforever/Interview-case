"""
AI 大模型面试专题演示。

涵盖图片中的所有面试问题：
1. OpenAI SDK 接入（模拟 Streaming / Tool Call / 多轮对话）
2. Trace / 链路追踪（记录每次调用的 latency / tokens / cost）
3. 批量评测脚本（RAG 评测集，按通过阈值分层）
4. 上下文压缩五层策略（演示各层触发条件与丢失风险）
5. RAG 评测集分层（精确匹配/语义相似/LLM-Judge）

所有接口均为演示用途，不调用真实 OpenAI（无需 API Key），
用确定性逻辑模拟模型响应，确保可离线运行。

接口：
- POST /api/llmdemo/chat              单轮/多轮对话（模拟 streaming SSE）
- POST /api/llmdemo/trace             记录一次调用 Trace
- GET  /api/llmdemo/traces            查看 Trace 列表
- POST /api/llmdemo/eval              批量评测（RAG 评测集）
- GET  /api/llmdemo/eval/stats        评测统计
- POST /api/llmdemo/compress          上下文压缩演示
- GET  /api/llmdemo/compress/strategy 五层压缩策略说明
- POST /api/llmdemo/reset             重置演示数据
"""
from __future__ import annotations

import asyncio
import json
import random
import time
import uuid
from datetime import datetime
from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/api/llmdemo", tags=["llmdemo"])

# ─── 内存存储 ──────────────────────────────────────────────────────────────────

_traces: list[dict] = []
_eval_results: list[dict] = []

# ─── 模拟模型回复（确定性，无需真实 API） ─────────────────────────────────────────

_SYSTEM_PERSONAS = {
    "assistant":   "你是一个专业的 AI 助手。",
    "code":        "你是一个资深的软件工程师，擅长代码审查和架构设计。",
    "rag":         "你是 RAG 知识库助手，基于检索到的上下文回答问题。",
}

# 按关键词匹配，返回模拟回复片段
_MOCK_ANSWERS = [
    ("redis", "Redis 是基于内存的高性能 KV 数据库，支持多种数据结构。常用命令：SET/GET/HSET/ZADD/LPUSH。"),
    ("jwt", "JWT 由 Header.Payload.Signature 三部分组成，Payload 可存用户 ID 和权限，Signature 用密钥防篡改。"),
    ("rag", "RAG（检索增强生成）= 向量检索 + LLM 生成。先用问题 embedding 检索相关文档，再拼入 Prompt 让 LLM 回答。"),
    ("评测", "RAG 评测可分三层：精确匹配（EM）、语义相似度（BERTScore）、LLM-Judge（GPT-4 打分），依次精度递增但成本也递增。"),
    ("压缩", "上下文压缩五层策略：① 滑动窗口截断 ② 摘要压缩 ③ 关键句提取 ④ 实体图谱保留 ⑤ 层次化记忆归档。"),
    ("trace", "Trace 记录每次 LLM 调用的输入/输出/耗时/tokens/成本，用于调试和优化 Prompt。"),
    ("openai", "OpenAI SDK 核心：openai.ChatCompletion.create(model, messages, stream=True)，streaming 返回 delta.content 片段。"),
    ("tool", "Tool Call（Function Calling）：在 messages 中声明工具 schema，模型返回 tool_calls，前端执行后把结果追加到 messages 继续对话。"),
]

_FALLBACK_ANSWER = (
    "这是一个很好的问题。从技术角度分析：\n\n"
    "1. **核心概念**：需要理解底层原理，而不仅仅是 API 用法\n"
    "2. **实际经验**：面试官更看重你踩过哪些坑\n"
    "3. **可量化结果**：说清楚优化了多少、耗时多少、准确率多少\n\n"
    "建议用 STAR 法则（场景-任务-行动-结果）来组织回答。"
)


def _mock_answer(question: str) -> str:
    q_lower = question.lower()
    for keyword, answer in _MOCK_ANSWERS:
        if keyword in q_lower:
            return answer
    return _FALLBACK_ANSWER


def _estimate_tokens(text: str) -> int:
    """估算 token 数（中文约 1.5 字/token，英文约 4 字/token）。"""
    chinese = sum(1 for c in text if '一' <= c <= '鿿')
    english = len(text) - chinese
    return int(chinese / 1.5 + english / 4) + 1


def _estimate_cost(prompt_tokens: int, completion_tokens: int, model: str = "gpt-3.5-turbo") -> float:
    """估算费用（USD）。"""
    prices = {
        "gpt-3.5-turbo":  (0.0005, 0.0015),   # per 1K tokens
        "gpt-4o-mini":    (0.00015, 0.0006),
        "gpt-4o":         (0.005, 0.015),
        "gpt-4-turbo":    (0.01, 0.03),
    }
    p_in, p_out = prices.get(model, (0.001, 0.002))
    return round((prompt_tokens / 1000) * p_in + (completion_tokens / 1000) * p_out, 6)


# ─── Schemas ──────────────────────────────────────────────────────────────────

class Message(BaseModel):
    role: str      # system / user / assistant / tool
    content: str


class ChatIn(BaseModel):
    messages: list[Message]
    model: str = "gpt-4o-mini"
    stream: bool = True
    temperature: float = 0.7
    system: str = "assistant"


class EvalItem(BaseModel):
    question: str
    ground_truth: str
    retrieved_context: str
    generated_answer: str


class EvalBatchIn(BaseModel):
    items: list[EvalItem]


class CompressIn(BaseModel):
    messages: list[Message]
    max_tokens: int = 2000
    strategy: str = "auto"  # auto / sliding / summarize / keysentence / entity / archive


# ─── 1. Chat（模拟 Streaming） ────────────────────────────────────────────────

@router.post("/chat")
async def chat(
    payload: ChatIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> StreamingResponse:
    """
    模拟 OpenAI Streaming 响应。
    SSE 格式：data: {"delta": "...", "done": false}
    最终：data: {"delta": "", "done": true, "usage": {...}}
    """
    # 取最后一条用户消息
    user_msg = next(
        (m.content for m in reversed(payload.messages) if m.role == "user"),
        "Hello"
    )
    answer = _mock_answer(user_msg)

    # 模拟 prompt tokens
    prompt_text = "\n".join(m.content for m in payload.messages)
    prompt_tokens = _estimate_tokens(prompt_text)
    completion_tokens = _estimate_tokens(answer)

    t0 = time.time()

    async def _gen():
        # 逐字符流式输出（模拟 streaming）
        words = []
        buf = ""
        for ch in answer:
            buf += ch
            if ch in "，。！？、\n " and buf:
                words.append(buf)
                buf = ""
        if buf:
            words.append(buf)

        for chunk in words:
            yield f"data: {json.dumps({'delta': chunk, 'done': False}, ensure_ascii=False)}\n\n"
            await asyncio.sleep(0.04)  # 模拟网络延迟

        latency_ms = round((time.time() - t0) * 1000)
        cost = _estimate_cost(prompt_tokens, completion_tokens, payload.model)

        # 自动记录 Trace
        _traces.append({
            "id": str(uuid.uuid4())[:8],
            "model": payload.model,
            "user_msg": user_msg[:80],
            "answer_preview": answer[:80],
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
            "latency_ms": latency_ms,
            "cost_usd": cost,
            "temperature": payload.temperature,
            "ts": datetime.utcnow().isoformat(),
            "user_id": current.id,
        })

        yield f"data: {json.dumps({'delta': '', 'done': True, 'usage': {'prompt_tokens': prompt_tokens, 'completion_tokens': completion_tokens, 'latency_ms': latency_ms, 'cost_usd': cost}}, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        _gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ─── 2. Trace ────────────────────────────────────────────────────────────────

@router.get("/traces")
async def get_traces(
    limit: int = Query(20, ge=1, le=100),
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    recent = list(reversed(_traces[-limit:]))
    if not recent:
        return {"traces": [], "stats": {}}

    total_cost = sum(t["cost_usd"] for t in recent)
    avg_latency = sum(t["latency_ms"] for t in recent) / len(recent)
    total_tokens = sum(t["total_tokens"] for t in recent)

    return {
        "traces": recent,
        "stats": {
            "count": len(recent),
            "total_cost_usd": round(total_cost, 6),
            "avg_latency_ms": round(avg_latency, 1),
            "total_tokens": total_tokens,
            "avg_tokens": round(total_tokens / len(recent)),
        },
    }


# ─── 3. 批量评测（RAG 评测集） ──────────────────────────────────────────────────

def _exact_match(answer: str, ground_truth: str) -> float:
    """精确匹配（规范化后比较）。"""
    def normalize(s: str) -> str:
        return s.strip().lower().replace(" ", "").replace("，", ",").replace("。", ".")
    return 1.0 if normalize(answer) == normalize(ground_truth) else 0.0


def _keyword_overlap(answer: str, ground_truth: str) -> float:
    """关键词重叠率（模拟语义相似度）。"""
    # 简单按词分割（中文按字）
    def tokens(s: str) -> set[str]:
        return set(s.lower().replace(" ", ""))
    a_tok, g_tok = tokens(answer), tokens(ground_truth)
    if not g_tok:
        return 0.0
    return round(len(a_tok & g_tok) / len(g_tok), 3)


def _llm_judge_score(answer: str, ground_truth: str, context: str) -> float:
    """
    模拟 LLM-Judge 打分（生产中调用 GPT-4 打 1-5 分）。
    这里用启发式规则模拟：长度合理 + 关键词覆盖 + 不是空答案。
    """
    if not answer.strip() or len(answer) < 10:
        return 0.2
    kw = _keyword_overlap(answer, ground_truth)
    length_score = min(1.0, len(answer) / max(len(ground_truth), 1))
    # 模拟 LLM Judge 不完全确定性（加少量噪声）
    noise = random.uniform(-0.05, 0.05)
    score = min(1.0, max(0.0, kw * 0.5 + length_score * 0.3 + 0.2 + noise))
    return round(score, 3)


# 评测阈值（生产可配置）
EVAL_THRESHOLDS = {
    "em_pass":     0.8,   # 精确匹配通过阈值
    "kw_pass":     0.6,   # 关键词重叠通过阈值
    "llm_pass":    0.7,   # LLM-Judge 通过阈值
}

# 回滚标准：连续 N 条低于阈值则触发回滚告警
ROLLBACK_WINDOW = 3
ROLLBACK_FAIL_RATE = 0.6


@router.post("/eval")
async def batch_eval(
    payload: EvalBatchIn,
    current: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """批量评测 RAG 输出，按三层指标分层打分。"""
    results = []
    for item in payload.items:
        em    = _exact_match(item.generated_answer, item.ground_truth)
        kw    = _keyword_overlap(item.generated_answer, item.ground_truth)
        judge = _llm_judge_score(item.generated_answer, item.ground_truth, item.retrieved_context)

        tier = (
            "pass_em"    if em >= EVAL_THRESHOLDS["em_pass"] else
            "pass_kw"    if kw >= EVAL_THRESHOLDS["kw_pass"] else
            "pass_judge" if judge >= EVAL_THRESHOLDS["llm_pass"] else
            "fail"
        )

        r = {
            "id": str(uuid.uuid4())[:8],
            "question": item.question[:60],
            "ground_truth": item.ground_truth[:60],
            "generated_answer": item.generated_answer[:60],
            "scores": {"exact_match": em, "keyword_overlap": kw, "llm_judge": judge},
            "tier": tier,
            "pass": tier != "fail",
            "ts": datetime.utcnow().isoformat(),
        }
        results.append(r)
        _eval_results.append(r)

    # 检查是否需要回滚
    recent_n = results[-ROLLBACK_WINDOW:]
    fail_rate = sum(1 for r in recent_n if not r["pass"]) / len(recent_n) if recent_n else 0
    need_rollback = fail_rate >= ROLLBACK_FAIL_RATE

    pass_count = sum(1 for r in results if r["pass"])
    tier_counts = {}
    for t in ["pass_em", "pass_kw", "pass_judge", "fail"]:
        tier_counts[t] = sum(1 for r in results if r["tier"] == t)

    return {
        "results": results,
        "summary": {
            "total": len(results),
            "pass": pass_count,
            "fail": len(results) - pass_count,
            "pass_rate": round(pass_count / len(results), 3) if results else 0,
            "tier_distribution": tier_counts,
            "thresholds": EVAL_THRESHOLDS,
        },
        "rollback_alert": need_rollback,
        "rollback_reason": f"最近 {ROLLBACK_WINDOW} 条失败率 {fail_rate:.0%} ≥ {ROLLBACK_FAIL_RATE:.0%}" if need_rollback else None,
    }


@router.get("/eval/stats")
async def eval_stats(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    if not _eval_results:
        return {"total": 0}
    pass_count = sum(1 for r in _eval_results if r["pass"])
    tier_counts = {t: sum(1 for r in _eval_results if r["tier"] == t)
                   for t in ["pass_em", "pass_kw", "pass_judge", "fail"]}
    return {
        "total": len(_eval_results),
        "pass": pass_count,
        "fail": len(_eval_results) - pass_count,
        "pass_rate": round(pass_count / len(_eval_results), 3),
        "tier_distribution": tier_counts,
        "avg_llm_judge": round(
            sum(r["scores"]["llm_judge"] for r in _eval_results) / len(_eval_results), 3
        ),
    }


# ─── 4. 上下文压缩五层策略 ─────────────────────────────────────────────────────

COMPRESS_STRATEGIES = [
    {
        "layer": 1,
        "name": "滑动窗口截断",
        "trigger": "总 token 数超过上下文窗口 80%",
        "method": "保留最近 N 轮对话，丢弃最早的消息",
        "loss_risk": "丢失早期的重要背景信息（如用户初始需求）",
        "cost": "极低（O(1)）",
        "code": 'messages = messages[-N:]  # 保留最近 N 条',
    },
    {
        "layer": 2,
        "name": "摘要压缩",
        "trigger": "滑动窗口后仍超限，或需要保留历史摘要",
        "method": "用 LLM 把被截断的历史对话压缩为一段摘要，插入 system 消息",
        "loss_risk": "摘要过度压缩可能丢失细节；摘要本身也消耗 tokens",
        "cost": "中（需要一次 LLM 调用）",
        "code": 'summary = llm.summarize(old_messages)\nmessages = [SystemMessage(f"历史摘要: {summary}")] + recent_messages',
    },
    {
        "layer": 3,
        "name": "关键句提取",
        "trigger": "对话中有大量冗余文本（如用户粘贴的文章）",
        "method": "用 TF-IDF / BM25 / 小型 LLM 提取每条消息的关键句",
        "loss_risk": "提取算法可能误判关键性；数值/代码等结构化内容不适合提取",
        "cost": "低（小模型或规则提取）",
        "code": 'key_sentences = extractive_summarize(message.content, ratio=0.3)',
    },
    {
        "layer": 4,
        "name": "实体图谱保留",
        "trigger": "长期对话，需要记住特定实体（人名/地名/配置项）",
        "method": "NER 提取命名实体，持久化到结构化存储，压缩时注入关键实体列表",
        "loss_risk": "实体关系/时序信息可能丢失；需要 NER 模型支持",
        "cost": "中（NER 模型推理）",
        "code": 'entities = ner_extract(messages)\nsystem_prefix = f"已知实体: {json.dumps(entities)}"',
    },
    {
        "layer": 5,
        "name": "层次化记忆归档",
        "trigger": "对话轮数 > 50 或跨会话场景",
        "method": "将历史对话分段归档到长期记忆（向量数据库），需要时检索注入",
        "loss_risk": "检索相关性不足时，关键信息未被召回；跨会话的一致性难保证",
        "cost": "高（向量化 + 存储 + 检索）",
        "code": 'vector_store.add(old_messages)\nrelevant = vector_store.search(current_query, top_k=3)',
    },
]


def _apply_compress(messages: list[dict], strategy: str, max_tokens: int) -> dict:
    total_before = sum(_estimate_tokens(m["content"]) for m in messages)

    if strategy == "sliding" or (strategy == "auto" and total_before > max_tokens):
        # 计算保留多少条消息
        kept, tokens = [], 0
        for msg in reversed(messages):
            t = _estimate_tokens(msg["content"])
            if tokens + t < max_tokens:
                kept.insert(0, msg)
                tokens += t
            else:
                break
        compressed = kept
        method_used = "sliding_window"
        removed = len(messages) - len(compressed)

    elif strategy == "summarize":
        # 模拟摘要：取前半段生成摘要
        mid = len(messages) // 2
        old_part = messages[:mid]
        summary_text = f"历史摘要（{len(old_part)} 条）：" + "；".join(
            m["content"][:20] for m in old_part if m["role"] == "user"
        )
        compressed = [{"role": "system", "content": summary_text}] + messages[mid:]
        method_used = "abstractive_summary"
        removed = len(messages) - len(compressed)

    else:
        compressed = messages
        method_used = "none"
        removed = 0

    total_after = sum(_estimate_tokens(m["content"]) for m in compressed)

    return {
        "original_count": len(messages),
        "compressed_count": len(compressed),
        "removed_count": removed,
        "original_tokens": total_before,
        "compressed_tokens": total_after,
        "compression_ratio": round(1 - total_after / max(total_before, 1), 3),
        "method_used": method_used,
        "compressed_messages": compressed,
        "strategies": COMPRESS_STRATEGIES,
    }


@router.post("/compress")
async def compress_context(
    payload: CompressIn,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    msgs = [m.dict() for m in payload.messages]
    return _apply_compress(msgs, payload.strategy, payload.max_tokens)


@router.get("/compress/strategy")
async def compress_strategy(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {"strategies": COMPRESS_STRATEGIES, "count": len(COMPRESS_STRATEGIES)}


# ─── 预置评测案例（点一下即可演示） ────────────────────────────────────────────

DEMO_EVAL_ITEMS = [
    {"question": "Redis 的 SETNX 命令作用是什么？",
     "ground_truth": "SETNX 是 SET if Not eXists，键不存在时才设置，用于实现分布式锁",
     "retrieved_context": "Redis 命令手册：SETNX key value，当 key 不存在时设置值，返回 1；已存在时不操作，返回 0。",
     "generated_answer": "SETNX 是 SET if Not eXists，键不存在时才设置，用于实现分布式锁"},
    {"question": "JWT 的 Payload 是否加密？",
     "ground_truth": "JWT Payload 仅 Base64 编码，不加密，任何人可解码查看内容",
     "retrieved_context": "JWT 由三部分组成：Header、Payload、Signature。Payload 使用 Base64URL 编码。",
     "generated_answer": "JWT 的 Payload 是 Base64 编码，不是加密，可以直接解码查看"},
    {"question": "什么是 RAG？",
     "ground_truth": "RAG（检索增强生成）通过向量检索召回相关文档，拼入 Prompt 让 LLM 基于上下文回答",
     "retrieved_context": "RAG = Retrieval-Augmented Generation，结合信息检索和生成模型。",
     "generated_answer": "RAG 是把文档向量化，检索后放入上下文，让模型基于事实回答"},
    {"question": "什么是 HyperLogLog？",
     "ground_truth": "HyperLogLog 是基数估算算法，用 12KB 内存估算海量集合去重计数，误差约 0.81%",
     "retrieved_context": "Redis HyperLogLog 命令：PFADD、PFCOUNT，内存占用固定 12KB。",
     "generated_answer": "不知道"},  # 模拟失败案例
    {"question": "上下文窗口压缩的最简单策略是什么？",
     "ground_truth": "滑动窗口截断：只保留最近 N 轮对话，丢弃早期消息",
     "retrieved_context": "常见压缩策略包括：滑动窗口、摘要压缩、关键句提取等。",
     "generated_answer": "滑动窗口，保留最近的消息，丢弃太早的内容"},
]


@router.get("/eval/demo-items")
async def get_demo_eval_items(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    return {"items": DEMO_EVAL_ITEMS}


@router.post("/reset")
async def reset(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    _traces.clear()
    _eval_results.clear()
    return {"message": "已重置所有演示数据"}
