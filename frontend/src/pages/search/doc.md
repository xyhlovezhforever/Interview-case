# 搜索自动补全

## 1. 这个场景在生产中要解决什么问题

用户在搜索框输入时，实时展示匹配的候选词。核心挑战：

- **高性能前缀查找**：词库可能有几十万条，O(n) 遍历太慢
- **输入抖动**：用户每次击键都发请求会打崩后端（100ms 输入 10 字 = 10 次请求）
- **热词排行**：热门词应该排在前面，体验更好
- **高亮展示**：把匹配前缀高亮出来，引导用户视线

## 2. 候选方案对比

| 方案 | 复杂度 | 适用场景 |
|---|---|---|
| **全量遍历** | O(N·M) | ❌ 词库 <1000，凑合用 |
| **Trie 前缀树** ✅ Demo | O(M + K) M=词长，K=结果数 | 词库 <100 万，内存可接受 |
| **Redis ZRANGEBYLEX** | O(log N + M) | 分布式部署，词库存 Redis |
| **Elasticsearch prefix query** | O(log N) | 词库超大，需要全文分词 |
| **Aho-Corasick 多模式** | O(N) 构建，O(M) 匹配 | 需要同时匹配多个关键词 |

## 3. Trie 实现原理

```
         root
        /    \
       R      K
      / \      \
     e   e      a
     d   d       \
     i   i        f
     s   s         \
                   k
```

每个节点存一个字符，叶节点存完整词。搜索 "Redit" 的过程：
1. 从 root 出发，依次查找 R→e→d→i→t
2. 找到节点 t 后，BFS 遍历所有子树，收集全部词
3. 结果按频次排序返回

插入复杂度：O(m)，m 是词长  
前缀搜索：O(m + k)，k 是结果数

## 4. 防抖 Debounce

```
时间轴：
  |---|---|---|---|---|---|
  输入 R  Re  Red  Redi  Redis（300ms 后）
                              ^ 才发一次请求
```

**实现**：

```ts
function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer); // 每次新值来都取消上一个 timer
  }, [value, delay]);
  return debounced;
}
```

每次 value 变化，先取消上一个 timer，再设置新 timer。只有 delay 内没有新输入，才真正更新。

**防抖 vs 节流**：
- 防抖：最后一次触发后延迟执行（适合搜索）
- 节流：固定时间间隔最多执行一次（适合滚动、resize）

## 5. 前端高亮渲染

后端用 regex 把匹配前缀包在 `<mark>` 中：

```python
def _highlight(word: str, prefix: str) -> str:
    pattern = re.compile(re.escape(prefix), re.IGNORECASE)
    return pattern.sub(lambda m: f"<mark>{m.group()}</mark>", word, count=1)
```

前端用 `dangerouslySetInnerHTML` 渲染：

```tsx
<span dangerouslySetInnerHTML={{ __html: item.highlight }} />
```

**安全注意**：生产中后端必须对词库内容做 XSS 转义（escape HTML 特殊字符），再拼接 `<mark>`，否则词库里存入 `<script>` 会执行。

## 6. 热词排行：Redis ZSET

```
ZINCRBY hot_words 1 "Redis 缓存穿透"   # O(log N)，原子递增
ZREVRANGE hot_words 0 9 WITHSCORES     # O(log N + M)，取 Top-10
```

ZSET 内部是跳表（Skip List）+ 哈希表：
- 哈希表保证 O(1) 单词查找
- 跳表保证 O(log N) 有序查找

## 7. 生产级扩展方案

### 分布式 Trie（Redis ZRANGEBYLEX）

把所有词插入 Redis ZSET，score 统一为 0，词本身作为 member。利用字典序实现前缀查找：

```
ZADD words 0 "Redis 缓存穿透"
ZADD words 0 "Redis 缓存击穿"
ZADD words 0 "React Hooks"

# 查 "Re" 开头
ZRANGEBYLEX words "[Re" "[Re\xff" LIMIT 0 10
```

优点：O(log N) 查找，跨进程共享，词库随时更新  
缺点：不支持拼音/分词，只能前缀匹配

### Elasticsearch

- 使用 `completion` 类型字段（FST 结构，内存优化）
- 支持拼音插件、同义词、词权重
- 适合词库 > 100 万、需要多语言搜索

## 8. 常见反模式

| 反模式 | 问题 | 正确做法 |
|---|---|---|
| 每次 keydown 都发请求 | QPS 爆炸，用户体验卡顿 | 防抖/节流 |
| 直接 innerHTML = 后端返回 | XSS 注入 | escape HTML 后再拼 `<mark>` |
| 线性遍历词库 | O(N) 慢 | Trie 或 Redis ZRANGEBYLEX |
| 热词存 MySQL COUNT(*) | 慢查询，锁竞争 | Redis ZINCRBY 原子操作 |

## 9. 面试追问

**Q: Trie 内存占用怎么控制？**  
A: 压缩 Trie（Patricia/Radix Tree）合并只有一个子节点的链，节省节点数。字典树 N 个词最坏 O(N×M) 节点，压缩后接近 O(N)。

**Q: 搜索词联想的实时性要求是多少？**  
A: 行业经验：<100ms 感觉"即时"，100-300ms "可接受"，>500ms 用户明显感知延迟。防抖 300ms + 网络 <50ms = 综合体验 350ms，可接受。

**Q: 如何实现个性化推荐？**  
A: 1. 记录用户历史搜索词（Redis ZSET per uid）；2. 搜索时合并个人热词和全局热词；3. 协同过滤（相似用户搜了什么）。

**Q: 搜索词有多语言怎么处理？**  
A: 拼音转换（pinyin 库）后额外建一棵 Trie；或用 Elasticsearch + 拼音分析器。
