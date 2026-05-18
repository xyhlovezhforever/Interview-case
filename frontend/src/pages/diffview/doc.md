# Diff 对比查看器

## 1. diff 算法选型

| 算法 | 复杂度 | 特点 |
|---|---|---|
| **LCS DP** | O(MN) 时间/空间 | 实现简单，适合小文件 |
| **Myers diff** | O((M+N)D) 时间，D=编辑距离 | Git、GNU diff 使用，大文件高效 |
| **Patience diff** | O(N log N) | GitHub 使用，结果更易读 |
| **Histogram diff** | O(N log N) | GitLab 使用，处理重复行更好 |

本演示使用 LCS DP，适合教学展示原理。

## 2. LCS 动态规划

```
dp[i][j] = old[:i] 和 new[:j] 的最长公共子序列长度

初始：dp[0][j] = dp[i][0] = 0

递推：
  if old[i-1] == new[j-1]:
      dp[i][j] = dp[i-1][j-1] + 1
  else:
      dp[i][j] = max(dp[i-1][j], dp[i][j-1])

回溯：从 dp[M][N] 反向追踪，得到 equal/delete/insert 序列
```

时间复杂度：O(MN)，M=旧行数，N=新行数。

## 3. 统一格式（Unified Diff）

Git `git diff` 的输出格式：

```diff
@@ -1,4 +1,5 @@
 def hello():          # 等号行（上下文）
-    print("hello")   # 删除行（-）
+    print("Hello!")  # 新增行（+）
+    return True       # 新增行（+）
 
 hello()
```

`@@ -1,4 +1,5 @@` 表示：旧文件从第 1 行起共 4 行，新文件从第 1 行起共 5 行。

## 4. Side-by-Side 视图

两列对比，左边旧版，右边新版，相同内容对齐，方便看具体改了什么。

```
旧版本                    |  新版本
──────────────────────────|──────────────────────────
  1 def process(id):      |    1 def process(id: int):
  2     data = get(id)    |    2     data = get_or_raise(id)
  3     return data       |    3     return data
- 4     # TODO: validate  |
```

## 5. 行内字符级 diff

对于"几乎相同的行"，可以进一步做字符级 diff，高亮具体改了哪些字：

```
旧：print("hello world")
新：print("Hello, World!")

字符级：print("<del>h</del><ins>H</ins>ello<ins>,</ins> <del>w</del><ins>W</ins>orld<del></del><ins>!</ins>")
```

## 6. 面试追问

**Q: Git diff 为什么比朴素 LCS 快？**  
A: Myers 算法利用"编辑距离通常很小"的特性，在 O((M+N)D) 内完成，而 D（改动行数）通常远小于 M+N。

**Q: 如何处理大文件 diff（10 万行）？**  
A: 1. 只 diff 可见窗口（虚拟化）；2. Worker 线程运行 diff 防阻塞主线程；3. 后端 diff，前端只渲染结果。

**Q: 如何实现"忽略空白"模式？**  
A: 对比前对每行做 `.strip()` 或 `re.sub(r'\s+', ' ', line)`，然后再做 diff。
