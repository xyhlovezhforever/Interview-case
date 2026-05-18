"""
密码安全与登录防护演示。

技术点：
1. 密码强度评分（熵值、字符集多样性、常见密码检测）
2. bcrypt/argon2 哈希对比（加盐、cost factor、时间消耗）
3. 登录防暴力破解（IP + 账号维度限流，失败锁定）
4. TOTP 二次验证（模拟 Google Authenticator）

接口：
- POST /api/pwdsecurity/strength      检测密码强度
- POST /api/pwdsecurity/hash          生成密码哈希（可选算法）
- POST /api/pwdsecurity/login-attempt 模拟登录（带失败锁定）
- GET  /api/pwdsecurity/login-status  查询账号锁定状态
- POST /api/pwdsecurity/unlock        解锁账号（演示用）
- POST /api/pwdsecurity/totp/generate 生成 TOTP 密钥
- POST /api/pwdsecurity/totp/verify   验证 TOTP 码
"""
from __future__ import annotations

import hashlib
import hmac
import math
import re
import struct
import time
import base64
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.core.deps import CurrentUser, get_current_user
from app.core.fake_redis import get_redis

router = APIRouter(prefix="/api/pwdsecurity", tags=["pwdsecurity"])

# 常见弱密码列表（演示用，生产环境应用完整的 HaveIBeenPwned 数据集）
COMMON_PASSWORDS = {
    "password", "123456", "12345678", "qwerty", "abc123",
    "111111", "123123", "admin", "letmein", "welcome",
    "monkey", "dragon", "master", "1234567890", "sunshine",
    "princess", "password1", "iloveyou", "123456789", "football",
}

# 失败锁定配置
MAX_FAILURES = 5
LOCK_DURATION = 300  # 5 分钟


# ─── 密码强度检测 ──────────────────────────────────────────────────────────────

def _calc_entropy(password: str) -> float:
    """计算密码的香农熵（bit）。"""
    if not password:
        return 0.0
    charset_size = 0
    if re.search(r'[a-z]', password): charset_size += 26
    if re.search(r'[A-Z]', password): charset_size += 26
    if re.search(r'\d', password): charset_size += 10
    if re.search(r'[!@#$%^&*(),.?":{}|<>]', password): charset_size += 32
    if charset_size == 0:
        charset_size = 10
    return len(password) * math.log2(charset_size)


def _score_password(password: str) -> dict:
    issues = []
    score = 0

    # 长度
    length = len(password)
    if length < 8:
        issues.append("长度不足 8 位")
    elif length < 12:
        score += 1
    elif length < 16:
        score += 2
    else:
        score += 3

    # 字符类型多样性
    has_lower = bool(re.search(r'[a-z]', password))
    has_upper = bool(re.search(r'[A-Z]', password))
    has_digit = bool(re.search(r'\d', password))
    has_special = bool(re.search(r'[!@#$%^&*(),.?":{}|<>_\-+=/\\]', password))

    types = sum([has_lower, has_upper, has_digit, has_special])
    if not has_lower: issues.append("缺少小写字母")
    if not has_upper: issues.append("缺少大写字母")
    if not has_digit: issues.append("缺少数字")
    if not has_special: issues.append("缺少特殊字符")
    score += types

    # 常见密码检测
    if password.lower() in COMMON_PASSWORDS:
        issues.append("属于常见弱密码（已被拖库暴露）")
        score = max(0, score - 3)

    # 连续字符检测
    if re.search(r'(.)\1{2,}', password):
        issues.append("含有 3 个以上重复字符")
        score -= 1

    # 键盘序列
    sequences = ['qwerty', 'asdfgh', 'zxcvbn', '123456', '098765']
    for seq in sequences:
        if seq in password.lower() or seq[::-1] in password.lower():
            issues.append(f"包含键盘序列 ({seq})")
            score -= 1
            break

    entropy = _calc_entropy(password)
    score = max(0, min(5, score))

    levels = ['极弱', '弱', '一般', '较强', '强', '极强']
    colors = ['#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#10b981']

    return {
        "score": score,
        "level": levels[score],
        "color": colors[score],
        "entropy_bits": round(entropy, 1),
        "length": length,
        "has_lower": has_lower,
        "has_upper": has_upper,
        "has_digit": has_digit,
        "has_special": has_special,
        "is_common": password.lower() in COMMON_PASSWORDS,
        "issues": issues,
        "suggestions": [
            "建议长度 ≥ 16 位" if length < 16 else None,
            "建议混合大小写字母" if not (has_lower and has_upper) else None,
            "建议加入特殊字符" if not has_special else None,
            "建议加入数字" if not has_digit else None,
            "建议使用密码管理器生成随机密码" if score < 3 else None,
        ],
    }


# ─── TOTP 实现（RFC 6238） ────────────────────────────────────────────────────

def _hotp(secret: bytes, counter: int) -> int:
    """HMAC-based One-Time Password（RFC 4226）。"""
    msg = struct.pack(">Q", counter)
    h = hmac.new(secret, msg, hashlib.sha1).digest()
    offset = h[-1] & 0x0F
    code = struct.unpack(">I", h[offset:offset + 4])[0] & 0x7FFFFFFF
    return code % 1_000_000


def _totp(secret: bytes, t: int | None = None, step: int = 30) -> str:
    """Time-based OTP：counter = Unix 时间 / step。"""
    t = t or int(time.time())
    counter = t // step
    return f"{_hotp(secret, counter):06d}"


# ─── Schemas ─────────────────────────────────────────────────────────────────

class StrengthIn(BaseModel):
    password: str


class HashIn(BaseModel):
    password: str
    algorithm: str = "bcrypt"  # bcrypt | sha256 | md5


class LoginIn(BaseModel):
    username: str
    password: str


class TotpVerifyIn(BaseModel):
    secret: str   # base32 编码的 secret
    code: str


# ─── Routes ──────────────────────────────────────────────────────────────────

@router.post("/strength")
async def check_strength(payload: StrengthIn) -> dict:
    return _score_password(payload.password)


@router.post("/hash")
async def hash_password(
    payload: HashIn,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """演示不同哈希算法的安全性对比。"""
    import hashlib as hl
    import time as t

    results = {}

    # MD5（不安全，演示用）
    t0 = t.perf_counter()
    md5 = hl.md5(payload.password.encode()).hexdigest()
    results["md5"] = {
        "hash": md5,
        "time_ms": round((t.perf_counter() - t0) * 1000, 3),
        "safe": False,
        "reason": "MD5 无盐、彩虹表秒破，禁止用于密码存储",
    }

    # SHA-256（稍好，但仍无盐）
    t0 = t.perf_counter()
    sha256 = hl.sha256(payload.password.encode()).hexdigest()
    results["sha256"] = {
        "hash": sha256,
        "time_ms": round((t.perf_counter() - t0) * 1000, 3),
        "safe": False,
        "reason": "SHA-256 速度太快，GPU 每秒可算数十亿次，无盐易被字典攻击",
    }

    # bcrypt（推荐）
    try:
        import bcrypt as _bcrypt
        t0 = t.perf_counter()
        salt = _bcrypt.gensalt(rounds=10)
        hashed = _bcrypt.hashpw(payload.password.encode(), salt).decode()
        results["bcrypt"] = {
            "hash": hashed,
            "time_ms": round((t.perf_counter() - t0) * 1000, 1),
            "safe": True,
            "reason": "bcrypt 内置随机盐，cost factor=10（约 100ms），抗 GPU 破解",
        }
    except ImportError:
        # bcrypt 未安装时，用 PBKDF2 演示
        t0 = t.perf_counter()
        import os
        salt_b = os.urandom(16)
        dk = hl.pbkdf2_hmac('sha256', payload.password.encode(), salt_b, 260000)
        hashed = f"$pbkdf2-sha256${salt_b.hex()}${dk.hex()}"
        results["pbkdf2"] = {
            "hash": hashed,
            "time_ms": round((t.perf_counter() - t0) * 1000, 1),
            "safe": True,
            "reason": "PBKDF2 迭代 260000 次，内置盐，计算慢，抗暴力破解",
        }

    return {"password": "***", "algorithms": results}


@router.post("/login-attempt")
async def login_attempt(
    payload: LoginIn,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """
    模拟登录 + 防暴力破解：
    - 同一账号失败 5 次，锁定 5 分钟
    - 正确密码：admin/admin 或 user/user
    """
    redis = get_redis()
    fail_key = f"login:fail:{payload.username}"
    lock_key = f"login:lock:{payload.username}"

    # 检查是否被锁定
    locked = await redis.exists(lock_key)
    if locked:
        ttl = await redis.ttl(lock_key)
        return {
            "success": False,
            "locked": True,
            "ttl_remain": ttl,
            "message": f"账号已锁定，请 {ttl} 秒后重试（防暴力破解）",
        }

    # 验证密码（演示用：admin/admin, user/user）
    valid_users = {"admin": "admin", "user": "user"}
    correct = valid_users.get(payload.username) == payload.password

    if correct:
        await redis.delete(fail_key)  # 成功后重置失败计数
        return {"success": True, "locked": False, "message": "登录成功"}

    # 失败：递增计数
    fails = await redis.incr(fail_key)
    await redis.expire(fail_key, LOCK_DURATION)

    if fails >= MAX_FAILURES:
        await redis.setex(lock_key, LOCK_DURATION, "1")
        await redis.delete(fail_key)
        return {
            "success": False,
            "locked": True,
            "ttl_remain": LOCK_DURATION,
            "message": f"连续失败 {MAX_FAILURES} 次，账号锁定 {LOCK_DURATION // 60} 分钟",
        }

    remain = MAX_FAILURES - int(fails)
    return {
        "success": False,
        "locked": False,
        "fail_count": int(fails),
        "remain_attempts": remain,
        "message": f"密码错误，还剩 {remain} 次机会",
    }


@router.get("/login-status")
async def login_status(
    username: str,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    fail_count = int(await redis.get(f"login:fail:{username}") or 0)
    locked = bool(await redis.exists(f"login:lock:{username}"))
    lock_ttl = await redis.ttl(f"login:lock:{username}") if locked else 0
    return {
        "username": username,
        "fail_count": fail_count,
        "locked": locked,
        "lock_ttl_remain": lock_ttl,
    }


@router.post("/unlock")
async def unlock(
    username: str,
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    redis = get_redis()
    await redis.delete(f"login:fail:{username}", f"login:lock:{username}")
    return {"message": f"账号 {username} 已解锁（演示用）"}


@router.post("/totp/generate")
async def totp_generate(
    current: Annotated[CurrentUser, Depends(get_current_user)] = None,
) -> dict:
    """生成 TOTP secret（演示实现 Google Authenticator 原理）。"""
    import os
    secret_bytes = os.urandom(20)
    secret_b32 = base64.b32encode(secret_bytes).decode()
    current_code = _totp(secret_bytes)
    next_refresh = 30 - (int(time.time()) % 30)
    return {
        "secret": secret_b32,
        "current_code": current_code,
        "next_refresh_in": next_refresh,
        "algorithm": "TOTP (RFC 6238) HMAC-SHA1",
        "step": 30,
        "note": "每 30 秒更新一次，输入当前 6 位码进行验证",
    }


@router.post("/totp/verify")
async def totp_verify(payload: TotpVerifyIn) -> dict:
    """验证 TOTP 码（允许前后 1 个时间步长的误差，容忍时钟偏差）。"""
    try:
        secret_bytes = base64.b32decode(payload.secret.upper())
    except Exception:
        raise HTTPException(400, "secret 格式错误，须 base32 编码")

    now = int(time.time())
    # 允许前后 1 步（30s）容忍时钟偏差
    valid_codes = {_totp(secret_bytes, now + delta) for delta in (-30, 0, 30)}
    valid = payload.code in valid_codes

    return {
        "valid": valid,
        "message": "验证成功" if valid else "验证失败（码已过期或错误）",
        "current_valid_code": _totp(secret_bytes, now),
        "next_refresh_in": 30 - (now % 30),
    }
