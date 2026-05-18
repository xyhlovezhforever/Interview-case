# 无限滚动（Infinite Scroll）

## 1. 场景与核心问题

微博、微信朋友圈、Twitter 的内容流：用户滚动到底部自动加载更多，无需手动翻页。

核心技术点：
- **何时触发加载**：监听用户滚动到接近底部
- **分页方式**：游标分页（keyset）而非 offset，防止内容错位
- **防重加载**：确保同一时刻只有一个请求在执行

## 2. IntersectionObserver

比监听 `scroll` 事件更高效：浏览器内置，不占用 JS 主线程。

```ts
// 在列表末尾放一个"哨兵"div
const sentinel = useRef<HTMLDivElement>(null);

useEffect(() => {
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting && hasMore && !loading) {
        fetchMore();
      }
    },
    { rootMargin: '200px' }  // 提前 200px 触发，避免白屏
  );
  observer.observe(sentinel.current!);
  return () => observer.disconnect();
}, [hasMore, loading, fetchMore]);
```

`rootMargin: '200px'` 表示哨兵离视口还有 200px 时就触发，用户感受不到加载延迟。

## 3. 游标分页 vs Offset 分页

### Offset 分页（有问题）

```sql
-- 第 1 页
SELECT * FROM posts ORDER BY id DESC LIMIT 10 OFFSET 0;
-- 第 2 页
SELECT * FROM posts ORDER BY id DESC LIMIT 10 OFFSET 10;
```

问题：如果翻第 2 页之前有 3 条新帖插入，第 2 页会重复显示已看过的内容。

深翻页性能也差：`OFFSET 10000` 需要扫描并丢弃 10000 行。

### 游标分页（正确做法）

```sql
-- 第 1 页（获取最新 10 条）
SELECT * FROM posts ORDER BY id DESC LIMIT 10;
-- 假设最后一条 id = 195

-- 第 2 页（游标 = 195）
SELECT * FROM posts WHERE id < 195 ORDER BY id DESC LIMIT 10;
```

优点：
- ✅ 新帖插入不影响已翻的页
- ✅ `WHERE id < cursor` 走索引，O(log N)，深翻页性能稳定
- ✅ 返回结果永远无重复

## 4. 防重加载

```ts
const loading = useRef(false);

const fetchMore = useCallback(async () => {
  if (loading.current) return;  // 防止并发
  loading.current = true;
  try {
    const data = await api.getFeed(cursor);
    setItems(prev => [...prev, ...data.items]);
    setCursor(data.next_cursor);
    setHasMore(data.has_more);
  } finally {
    loading.current = false;
  }
}, [cursor]);
```

用 `useRef` 而非 `useState` 存 loading 状态，避免闭包捕获旧值问题。

## 5. 竞态请求处理

快速滚动时可能发出多个请求，用 `AbortController` 取消过时请求：

```ts
const abortRef = useRef<AbortController | null>(null);

const fetchMore = async () => {
  abortRef.current?.abort();
  abortRef.current = new AbortController();
  const data = await api.getFeed(cursor, { signal: abortRef.current.signal });
  // ...
};
```

## 6. 超长列表内存优化

无限滚动不断追加 DOM，超过 ~5000 条会明显卡顿。解决方案：

1. **结合虚拟列表**：react-window/react-virtual，只渲染可视区 DOM
2. **裁剪旧数据**：保留最近 200 条，往上滚时重新加载
3. **图片懒加载**：滚出视口的图片卸载 src，进入时重新设置

## 7. 面试追问

**Q: IntersectionObserver 和 scroll 事件有什么区别？**  
A: scroll 事件在 JS 主线程执行，高频触发影响性能，需要节流。IntersectionObserver 在浏览器内部计算，只在进入/退出视口时回调，性能更好。

**Q: 游标分页的 cursor 应该用什么字段？**  
A: 通常用唯一且有序的字段：自增 ID（最简单）、时间戳+ID 组合（支持时间排序）。避免用 created_at 单独做游标（同一毫秒可能有多条）。

**Q: 如何实现"下拉刷新"？**  
A: touch 事件检测手指下拉距离，超过阈值触发刷新动画 + 重置数据（cursor=null，重新加载第一页）。
