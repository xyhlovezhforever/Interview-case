# 分片上传 & 断点续传

## 1. 为什么需要分片上传

### 大文件的核心挑战

直接用 `<input type="file">` + `fetch/axios` 上传大文件会遇到一系列问题：

**网络层问题**
- 单次 HTTP 请求传输大文件，任意一次网络抖动就会导致整个上传失败，必须从头开始
- 家庭宽带上行带宽通常只有 10~50 Mbps，上传 1GB 文件耗时 3~13 分钟，期间断线概率极高
- 浏览器默认 HTTP 超时（通常 30~60s），服务端 Nginx 也有 `client_body_timeout`，大文件极易超时

**服务端问题**
- 服务端需要一次性读完整个请求体才能处理，内存占用高
- 单文件上传请求无法并行，带宽利用率低
- 后端进程/线程被长时间占用，影响其他请求处理

**用户体验问题**
- 没有进度反馈，用户不知道上传到哪了
- 失败后无法继续，只能重传（断点续传解决此问题）

### 分片上传的三大优势

**断点续传（Resumable Upload）**
```
上传到 60% → 网络断开
重新连接 → 查询已上传分片 → 从第 61% 继续
用户只需补传 40%，而不是重头来
```

**并行加速（Parallel Upload）**
```
单线程上传 100 片：100 片 × 0.5s/片 = 50s
4 并发上传 100 片：≈ 25s（受带宽上限，不能无限加速）
```

**流式处理（Streaming）**
```
服务端每收到一片就可以落盘/处理，不需要等完整文件
内存只需容纳单片大小（如 5MB），而非整个文件
```

---

## 2. 候选方案对比

### 三种方案横向对比

| 维度 | 直接上传 | 分片上传（自建） | 对象存储直传（OSS/S3） |
|------|----------|----------------|----------------------|
| **实现复杂度** | ⭐ 极简 | ⭐⭐⭐⭐ 复杂 | ⭐⭐⭐ 中等 |
| **断点续传** | 否 | ✅ 是 | ✅ 是（Multipart Upload） |
| **大文件支持** | < 100MB | 任意大小 | 任意大小（最大 5TB） |
| **服务器带宽消耗** | 高（走服务器） | 高（走服务器） | **零**（直传 OSS，不过服务器） |
| **服务器存储** | 需要 | 需要（临时 + 最终） | **不需要** |
| **MD5 校验** | 手动实现 | 手动实现 | 云端自动（ETag） |
| **CDN 加速** | 需单独配 | 需单独配 | **原生支持** |
| **成本** | 服务器带宽费 | 服务器带宽费 | 按存储+流量计费（通常更便宜） |
| **适用场景** | 小文件（<10MB）、内网 | 自建存储、合规要求不出公有云 | **生产首选**，大文件，ToC |

> 本 Demo 使用「分片上传（自建）」方案，完整演示 init→chunk→merge 流程和断点续传逻辑。
> 生产大型项目强烈建议迁移到 OSS 直传方案（见第 8 节）。

---

## 3. 本 Demo 的实现

### 整体流程

```mermaid
flowchart TD
    A[前端选择文件] --> B[计算各分片 MD5 + 整体 MD5]
    B --> C[POST /upload/init<br/>filename, file_md5, file_size,<br/>total_chunks, chunk_size]
    C --> D{服务端 MD5 已存在?}
    D -->|是| E[返回 instant=true<br/>⚡ 秒传！]
    D -->|否| F[返回 upload_id]
    F --> G[并发上传分片循环<br/>POST /upload/chunk<br/>upload_id + chunk_index + chunk_md5 + 文件片]
    G --> H{该片 chunk_md5 校验通过?}
    H -->|否| I[返回 400，前端标红，可重传]
    H -->|是| J[写入临时目录<br/>tmp/{upload_id}/chunk_{index}]
    J --> G
    G -->|所有分片完成| K[POST /upload/merge<br/>upload_id]
    K --> L[按序拼接所有分片]
    L --> M[校验整体 MD5]
    M -->|不匹配| N[返回 500，清理临时文件]
    M -->|匹配| O[移动到最终存储路径]
    O --> P[清理临时分片文件]
    P --> Q[返回文件信息]

    style E fill:#fef3c7,stroke:#f59e0b
    style I fill:#fee2e2,stroke:#ef4444
    style N fill:#fee2e2,stroke:#ef4444
    style Q fill:#dcfce7,stroke:#10b981
```

### 暂停/继续 流程

```mermaid
flowchart LR
    S[uploading] -->|用户点暂停| P[paused]
    P -->|用户点继续| Q{查询已传分片<br/>GET /upload/progress/:id}
    Q --> R[过滤出 pending/error 分片]
    R --> S
```

断点续传关键：
- 前端在「继续」时，先调 `GET /upload/progress/:id` 获取服务端已收到的分片列表
- 对比本地 chunks，只重传服务端未记录的分片
- 即使浏览器刷新，只要记住 `upload_id`，就可以从任意位置续传

---

## 4. 秒传原理

### 基于 MD5 的文件去重

```mermaid
sequenceDiagram
    participant F as 前端
    participant S as FastAPI
    participant D as 数据库/索引

    F->>F: 计算整体文件 MD5 = "abc123..."
    F->>S: POST /upload/init  {file_md5: "abc123..."}
    S->>D: SELECT * FROM file_index WHERE md5 = "abc123..."
    D-->>S: 命中！path = "/storage/2024/abc123.mp4"
    S-->>F: {instant: true, upload_id: "xxx", url: "..."}
    Note over F: 不需要上传任何分片
    F->>F: 显示"秒传成功"
```

**实现要点：**
1. 服务端维护一个 `file_index` 表，记录 `md5 → 存储路径` 的映射
2. init 接口先查这张表，命中则直接返回秒传成功
3. 秒传节省了上行带宽和服务器存储（同一文件只存一份）

**秒传的版权风险（详见第 8 节）：**
- 攻击者只需知道文件 MD5，无需实际持有文件，即可"上传"任意内容
- 网盘平台因此被监管要求在内容审核前不允许秒传
- 解决方案：上传前对 MD5 加盐，防止伪造

---

## 5. 错误案例 & 反模式

### 5.1 不校验分片 MD5（传输损坏，静默错误）

**场景：**
```
前端计算分片 MD5 = "aaa111"
网络传输时 bit flip（TCP 校验码偶尔会放行）
服务端收到的分片数据 MD5 = "aaa112"
服务端没有校验 → 直接存储损坏的分片
合并后 → 文件损坏，但没有任何报错
用户下载后播放：视频花屏/文档乱码
```

**危害等级：高**（数据静默损坏，难以发现，可能要等到用户投诉才知道）

**正确做法：**
```python
# 服务端 chunk 接口中
import hashlib

received_md5 = hashlib.md5(chunk_data).hexdigest()  # 计算收到的分片 MD5
if received_md5 != request.form.get('chunk_md5'):   # 对比前端声明的 MD5
    raise HTTPException(400, "Chunk MD5 mismatch, data corrupted in transit")
```

---

### 5.2 合并后不校验整体 MD5（更危险的同款）

即使每个分片都校验了 MD5，合并时也可能出错：
- 分片顺序写错（index 排序 bug）
- 某个分片写了两遍
- 分片文件被磁盘损坏覆盖

**后果：** 每个分片单独看都是好的，合并后文件损坏。

**正确做法：**
```python
# merge 接口中
merged_md5 = hashlib.md5(open(final_path, 'rb').read()).hexdigest()
if merged_md5 != upload_record.file_md5:
    os.remove(final_path)  # 删除损坏的文件
    raise HTTPException(500, f"Merged file MD5 mismatch: expected {upload_record.file_md5}, got {merged_md5}")
```

---

### 5.3 前端没有并发控制（浏览器 socket 耗尽）

**错误做法：**
```javascript
// 把所有分片同时 Promise.all 并发上传
const promises = chunks.map(chunk => uploadChunk(chunk));
await Promise.all(promises); // 如果有 200 片，同时发 200 个请求！
```

**后果：**
- 浏览器同域名最大并发 HTTP/1.1 连接数为 6（HTTP/2 多路复用除外）
- 超出 6 个的请求在浏览器层排队，不是被拒绝
- 实际上并发 200 个请求 → 200 个 XHR 对象同时占用内存 → 浏览器可能 OOM
- 服务端连接池被耗尽，其他接口无法响应

**正确做法（并发控制池）：**
```javascript
// 本 Demo 实现的 worker 池
const MAX_CONCURRENT = 3;

const worker = async () => {
  while (idx < pending.length) {
    if (paused) break;
    const chunk = pending[idx++]; // 原子取下一个待传片（闭包共享 idx）
    await uploadChunk(chunk);     // 等待这一片传完再取下一片
  }
};

// 启动 MAX_CONCURRENT 个 worker，每个 worker 串行，整体 MAX_CONCURRENT 并发
await Promise.all(Array.from({ length: MAX_CONCURRENT }, worker));
```

**推荐并发数：** 3~5 个（详见第 7 节性能基准）。

---

### 5.4 分片临时文件不清理（磁盘撑爆）

**场景：**
- 用户上传了 50% 后关掉浏览器，永远不会再回来
- 临时目录 `tmp/{upload_id}/` 中的分片文件永远留在磁盘上
- 每天有 1000 个这样的"僵尸上传"，每个 100MB → 3 天后磁盘多占 300GB

**正确做法：两层清理**

```python
# 1. 定时任务（每小时运行）：清理超过 24 小时未活动的临时目录
import os, time, shutil

def cleanup_stale_uploads(tmp_dir: str, max_age_seconds: int = 86400):
    for upload_id in os.listdir(tmp_dir):
        path = os.path.join(tmp_dir, upload_id)
        mtime = os.path.getmtime(path)
        if time.time() - mtime > max_age_seconds:
            shutil.rmtree(path, ignore_errors=True)
            db.delete_upload_record(upload_id)

# 2. merge 成功后立即清理
async def merge_upload(upload_id: str):
    ...
    shutil.rmtree(f"tmp/{upload_id}")  # 合并成功后清理临时目录
    await db.mark_upload_complete(upload_id)
```

生产建议：
- 临时文件存在专门的磁盘分区，和最终存储隔离
- 监控临时目录大小，超过阈值告警
- 考虑用对象存储（OSS）存临时分片，避免本机磁盘压力

---

## 6. 核心代码逐行注释

### `init_upload` 接口逐行注释（Python/FastAPI）

```python
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from pathlib import Path
import hashlib, os, json

router = APIRouter()

class InitUploadRequest(BaseModel):
    filename: str        # 原始文件名（用于最终存储命名）
    file_md5: str        # 前端计算的整体文件 MD5（秒传判断依据）
    file_size: int       # 文件总大小（字节），用于存档和限制超大文件
    total_chunks: int    # 分片总数，服务端用于判断是否所有分片都已收到
    chunk_size: int      # 单片大小（字节），用于校验分片完整性

@router.post("/upload/init")
async def init_upload(
    req: InitUploadRequest,
    db: AsyncSession = Depends(get_db),
    current_user = Depends(get_current_user),  # 必须登录才能上传
):
    # ── 步骤1: 文件大小限制检查 ─────────────────────────────────────
    # 防止用户上传超大文件耗尽磁盘
    MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024  # 5 GB
    if req.file_size > MAX_FILE_SIZE:
        raise HTTPException(413, f"File too large: {req.file_size} bytes > {MAX_FILE_SIZE}")

    # ── 步骤2: 分片数合法性检查 ─────────────────────────────────────
    # 防止 total_chunks 传入 0 或超大值（如攻击者伪造 total_chunks=99999）
    expected_chunks = (req.file_size + req.chunk_size - 1) // req.chunk_size
    if req.total_chunks != expected_chunks:
        raise HTTPException(400, f"total_chunks mismatch: expected {expected_chunks}, got {req.total_chunks}")

    # ── 步骤3: 秒传检查（查文件索引）──────────────────────────────────
    # 查询数据库中是否已有相同 MD5 的已完成文件
    # 注意：只有状态为 "completed" 的记录才能用于秒传，避免用未完成的上传做秒传
    existing = await db.execute(
        select(FileIndex)
        .where(FileIndex.md5 == req.file_md5)
        .where(FileIndex.status == "completed")
    )
    existing_file = existing.scalar_one_or_none()

    if existing_file:
        # 命中秒传！直接返回已有文件的信息，不创建新的 upload_id
        # 同时在 user_files 表中为当前用户添加一条引用记录（文件本身不复制）
        await db.execute(
            insert(UserFile).values(
                user_id=current_user.id,
                file_index_id=existing_file.id,
                original_filename=req.filename,
                created_at=datetime.utcnow(),
            )
        )
        await db.commit()

        return {
            "instant": True,            # 前端据此显示"秒传成功"
            "upload_id": existing_file.upload_id,  # 已有的 upload_id
            "filename": req.filename,
            "file_size": req.file_size,
            "file_md5": req.file_md5,
        }

    # ── 步骤4: 创建新的上传会话 ─────────────────────────────────────
    # 生成唯一 upload_id（UUID v4），用于后续分片上传和合并的索引
    upload_id = str(uuid.uuid4())

    # 创建临时目录，用于存储分片文件
    # 路径格式：/tmp/uploads/{upload_id}/
    tmp_dir = Path(settings.UPLOAD_TMP_DIR) / upload_id
    tmp_dir.mkdir(parents=True, exist_ok=True)

    # 将上传会话元信息写入数据库
    # 状态设为 "pending"，merge 成功后改为 "completed"
    await db.execute(
        insert(UploadSession).values(
            upload_id=upload_id,
            user_id=current_user.id,
            filename=req.filename,
            file_md5=req.file_md5,
            file_size=req.file_size,
            total_chunks=req.total_chunks,
            chunk_size=req.chunk_size,
            status="pending",
            created_at=datetime.utcnow(),
            updated_at=datetime.utcnow(),
        )
    )
    await db.commit()

    # ── 步骤5: 返回 upload_id 给前端 ────────────────────────────────
    return {
        "instant": False,      # 不是秒传，需要实际上传
        "upload_id": upload_id,
        "filename": req.filename,
        "file_size": req.file_size,
        "file_md5": req.file_md5,
    }
```

---

## 7. 性能基准

### 分片大小对上传性能的影响

```
测试环境：100Mbps 上行带宽，200 个分片，不同分片大小

分片大小    分片数    建立连接次数    总上传时间（3 并发）    内存占用
1 KB        10000     10000          很慢（HTTP 开销 >> 传输时间）  低
50 KB       200       200            较慢                           低
1 MB        10        10             快                             中
5 MB        2         2              极快（分片少，充分利用带宽）   高
50 MB       1         1              与直接上传无异                 很高

结论：生产推荐 5~10 MB/分片，平衡了 HTTP 开销和内存使用
      本 Demo 使用 50 KB 是为了让演示更直观（分片多，能看到进度格子变化）
```

### 并发分片数推荐

```
测试场景：100 个分片，100Mbps 上行，各并发数下的总用时

并发数 1:  100s（串行，带宽利用率低）
并发数 3:  38s  （推荐，兼顾速度和服务端压力）
并发数 5:  24s  （较好）
并发数 10: 22s  （收益递减，RTT 已成瓶颈）
并发数 20: 22s  （无明显提升，但服务端压力翻倍）
并发数 50: 服务端连接池可能告警

推荐并发数：3~5
- 少于 3：带宽利用率不佳
- 多于 5：收益递减，服务端连接压力增加
- HTTP/2 下：单连接多路复用，"并发数"含义变了，可适当提高到 10~20
```

### 断点续传的性能影响

```
场景：1 GB 文件（200 个 5MB 分片），上传到 60% 时断线

不支持断点续传：重新上传 1 GB = 用户多等 8 分钟（100Mbps 上行）
支持断点续传：只需补传 40% = 400MB，少等约 5 分钟

对于企业用户上传大型视频/数据文件，断点续传是不可缺少的功能
```

---

## 8. 系统设计延伸

### OSS 直传（生产首选方案）

```mermaid
sequenceDiagram
    participant F as 前端
    participant S as 后端服务
    participant O as 阿里云 OSS / AWS S3

    F->>S: POST /upload/presign  {filename, file_size}
    S->>O: 生成预签名 URL（有效期 1h）
    O-->>S: presigned_url
    S-->>F: {presigned_url, object_key}
    
    F->>O: PUT {presigned_url}  (直接上传到 OSS，不过服务器)
    O-->>F: 200 OK  ETag: "md5..."
    
    F->>S: POST /upload/confirm  {object_key, etag}
    S->>O: HEAD {object_key}  (验证文件确实存在)
    O-->>S: Content-Length, ETag
    S->>S: 写数据库记录
    S-->>F: {file_url}
```

**优势：**
- 上传流量完全不经过服务器，带宽成本为零
- OSS 原生支持 Multipart Upload（分片），且有 SDK 封装
- 文件直接存到 CDN 节点，下载自动加速
- 服务器完全不需要存储磁盘

**实现关键：**
```python
# 后端生成预签名 URL（有效期内前端可直接上传）
import boto3

s3 = boto3.client('s3',
    aws_access_key_id=settings.AWS_KEY,
    aws_secret_access_key=settings.AWS_SECRET
)

presigned_url = s3.generate_presigned_url(
    'put_object',
    Params={
        'Bucket': settings.S3_BUCKET,
        'Key': f"uploads/{user_id}/{filename}",
        'ContentType': content_type,
    },
    ExpiresIn=3600  # 1 小时有效
)
```

### 断点续传最佳实践

**服务端：**
1. `upload_id` 对应的元数据持久化到 DB（Redis 可能挥发）
2. 分片文件写入后立即记录到 DB `chunk_records` 表
3. `GET /upload/progress/:id` 接口返回已成功写入 DB 的分片列表
4. 提供超时清理机制（如 7 天内没有活动则清理）

**前端：**
1. `upload_id` 存入 `localStorage`，刷新后仍可续传
2. 续传前查询 `/upload/progress` 获取服务端已有分片，避免重传
3. 网络错误时自动重试（最多 3 次），指数退避

### 秒传的版权风险

秒传的本质是"用 MD5 代替文件内容"，这引发了一个安全问题：

**攻击场景（MD5 盗链）：**
```
1. 攻击者得知某个版权文件的 MD5（如从盗版网站泄露）
2. 攻击者发起 init_upload 请求，file_md5 = 版权文件的 MD5
3. 服务端判断秒传，将文件"链接"到攻击者账号
4. 攻击者从未持有版权文件，却能下载它
```

**监管背景：**
2019 年，国家版权局要求网盘服务商在内容安全审核通过前，不允许使用秒传功能。
这也是为什么现在主流网盘（百度、阿里云盘）的秒传功能越来越少见。

**缓解措施：**
1. 内容安全审核前不允许秒传（先传，后审，通过后才入库）
2. MD5 + 文件大小双重匹配（减少误命中概率，但仍不能从根本解决）
3. 对上传的 MD5 加盐哈希：`key = hash(md5 + secret_salt)`，防止外部猜测
4. 对版权敏感内容单独处理，不走秒传逻辑

---

## 9. 面试常见追问

### Q1：分片大小如何选择？

**A：**
主要考虑三个因素：

1. **HTTP 开销**：每个分片都是一次 HTTP 请求，有建连/握手开销。分片太小（如 1KB），HTTP 开销比传输时间还长，效率极低。
2. **内存占用**：分片越大，前端读取和服务端接收时占用的内存越多。对于服务器，每个并发上传的 chunk 都需要一块内存。
3. **重传代价**：分片越大，单片失败重传的代价越大。

实践经验：
- 小文件（< 10MB）：不分片，直接上传
- 中型文件（10MB~1GB）：5~10 MB/片，3~5 并发
- 超大文件（> 1GB）：10~100 MB/片，考虑 OSS Multipart Upload

---

### Q2：如何保证分片上传的原子性？

**A：** 分片上传本身不是原子操作，需要通过设计来保证最终一致性：

1. **分片级原子**：每个分片写入临时文件后，立即在 DB 中记录（MD5 + 分片序号 + 路径）。如果写 DB 失败，临时文件也要回滚删除。

2. **合并级原子**：merge 操作应该是：
   - 先合并到临时最终文件
   - 校验整体 MD5
   - MD5 匹配后，原子替换（rename）为最终文件
   - 清理临时分片
   
   注意：磁盘 rename 在同一文件系统内是原子的（POSIX 保证），跨文件系统不是。

3. **幂等性**：同一个分片上传两次，结果应该相同（覆盖写入），不会导致文件损坏或错误。

---

### Q3：如果 merge 时发现某个分片缺失怎么处理？

**A：**

```python
async def merge_upload(upload_id: str):
    session = await db.get_upload_session(upload_id)
    chunks_in_db = await db.get_chunks(upload_id)
    
    # 校验所有分片都已上传
    uploaded_indices = {c.chunk_index for c in chunks_in_db}
    expected_indices = set(range(session.total_chunks))
    missing = expected_indices - uploaded_indices
    
    if missing:
        raise HTTPException(400, {
            "message": "Some chunks are missing",
            "missing_chunks": sorted(missing),  # 告诉前端缺哪些片
        })
    
    # 所有分片都有，开始合并
    ...
```

前端收到 400 后，可以根据 `missing_chunks` 只重传缺失的那几片。

---

### Q4：秒传如何防止 MD5 碰撞攻击？

**A：**

MD5 已被证明可以人为制造碰撞（不同内容产生相同 MD5），因此：

1. **使用 SHA-256 代替 MD5**：目前没有实用的 SHA-256 碰撞攻击
2. **MD5 + 文件大小双重匹配**：碰撞文件大小通常不同
3. **高价值文件用 SHA-256**：计算稍慢但安全

本 Demo 使用的是 SHA-256 前 16 字节模拟 MD5（标注在代码注释中），生产中应使用完整 SHA-256 或专业的 SparkMD5 库。

---

### Q5：上传进度如何在多标签页/刷新后恢复？

**A：**

**前端持久化：**
```javascript
// 上传开始时写入 localStorage
localStorage.setItem(`upload_session_${file.name}`, JSON.stringify({
  uploadId,
  fileMd5,
  totalChunks: chunks.length,
}));

// 页面加载时检查是否有未完成的上传
const session = localStorage.getItem(`upload_session_${file.name}`);
if (session) {
  const { uploadId, fileMd5 } = JSON.parse(session);
  // 查询服务端已传分片，提示用户是否继续
  const progress = await fetchUploadProgress(uploadId);
  showResumeDialog(progress);
}
```

**服务端支持：**
- `GET /upload/progress/:upload_id` 返回已成功接收的分片列表
- upload_session 记录存储在 DB 中（不用 Redis，避免 TTL 过期）
- 提供合理的过期策略（如 7 天未活动自动清理）

---

### Q6：如何做上传的限速和限额？

**A：**

**用户存储配额：**
```python
# init_upload 时检查用户已用空间
used = await db.get_user_storage_used(user_id)
if used + req.file_size > user.storage_quota:
    raise HTTPException(403, f"Storage quota exceeded: {used}/{user.storage_quota} bytes")
```

**上传速率限制：**
- 通过限流（rate limiting）控制 `/upload/chunk` 接口的调用频率
- 结合 NGINX 的 `limit_rate` 限制单连接带宽：
  ```nginx
  location /api/upload/chunk {
      limit_rate 10m;  # 限制每个连接最大 10 MB/s
  }
  ```

**并发上传数限制：**
```python
# Redis 计数当前用户正在进行的上传任务数
active_uploads = await redis.incr(f"upload_active:{user_id}")
if active_uploads > 3:
    await redis.decr(f"upload_active:{user_id}")
    raise HTTPException(429, "Too many concurrent uploads")
# 上传完成后 DECR
```
