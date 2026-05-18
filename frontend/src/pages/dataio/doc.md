# 数据导入导出

## 1. 导出方案

### StreamingResponse（推荐大文件）

```python
def _gen():
    yield header_bytes
    for row in query_db_cursor():  # 数据库游标逐行读取
        yield to_csv_line(row).encode()

return StreamingResponse(_gen(), media_type="text/csv")
```

优点：内存恒定（只缓存当前行），适合百万行导出  
缺点：无法预知总行数，不能显示进度

### 全量内存导出（小文件）

适合 <10 万行，简单场景。

### 异步任务导出（超大文件）

>10 万行，先提交任务，后台生成文件，完成后通知用户下载。

## 2. UTF-8 BOM

Excel 打开 CSV 中文乱码的原因：Excel 默认以 GBK 读取，UTF-8 无 BOM 时识别失败。

解决方案：导出时在文件开头写入 BOM 标记：
```python
content.encode("utf-8-sig")  # utf-8-sig = UTF-8 with BOM
```

## 3. 导入校验最佳实践

```python
errors = []
for i, row in enumerate(reader, start=2):
    # 1. 字段存在性
    if not row.get("name"):
        errors.append(f"第{i}行：name 为空")
    # 2. 枚举值
    if row["dept"] not in VALID_DEPTS:
        errors.append(f"第{i}行：dept 非法")
    # 3. 数值范围
    if not (0 < float(row["salary"]) < 1_000_000):
        errors.append(f"第{i}行：salary 超出范围")
    # 4. 格式验证
    try:
        datetime.strptime(row["hire_date"], "%Y-%m-%d")
    except ValueError:
        errors.append(f"第{i}行：hire_date 格式错误")
```

返回格式：`{success: N, error_count: M, errors: [...], preview: [...]}`

## 4. 面试追问

**Q: 100 万行 Excel 如何导出不 OOM？**  
A: 1. StreamingResponse 逐行 yield；2. 数据库游标读取（不一次性 fetchall）；3. 大文件走异步任务队列。

**Q: 导入时如何保证原子性（要么全成功要么全失败）？**  
A: 先全量校验，无错误再批量 INSERT（事务包裹）。或用 COPY 命令（PostgreSQL 原子批量导入）。

**Q: 前端如何显示下载进度？**  
A: 使用 fetch + ReadableStream 读取响应体，累计 bytes / Content-Length 计算百分比。Axios 的 `onDownloadProgress` 也可以。
