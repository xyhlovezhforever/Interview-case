# 虚拟列表（百万行渲染）

## 1. 这个场景在生产中要解决什么问题

当列表数据量很大（数万~数百万行）时，直接渲染全部 DOM 节点：

- **内存爆炸**：100 万行 × 每行 ~5 个 DOM 节点 = 500 万节点
- **首次渲染慢**：挂载 100 万 DOM 节点需要数秒甚至几十秒
- **滚动卡顿**：浏览器 Layout/Paint 大量 DOM 导致帧率下降

虚拟列表的核心思路：**只渲染可视区域内的行**，其他行用高度占位撑开滚动条。

## 2. 核心算法

```
可视区域高度 H，滚动偏移 scrollTop，每行高度 rowH

起始行 = Math.floor((scrollTop - buffer) / rowH)   → startIndex
结束行 = Math.ceil((scrollTop + H + buffer) / rowH) → endIndex

渲染行数 = endIndex - startIndex + 1  ≈  H/rowH + 2*BUFFER  ≈ 常数
```

每行绝对定位：

```tsx
<div style={{
  position: 'absolute',
  top: index * rowH,  // 每行 top = 行号 × 行高
  height: rowH,
}} />
```

总容器高度 = total × rowH（撑开滚动条）。

## 3. Buffer（超扫描 Overscan）

为什么需要 buffer？
- 用户快速滚动时，新行还在加载，如果没有 buffer 会看到空白行
- buffer 行在可视区域外，用户看不到，但 DOM 已经就绪

典型配置：buffer = 5 行（上下各多渲染 5 行）

## 4. 数据按需拉取

大数据集不能一次性加载，需要按需拉取：

```
滚动到行 startIndex ~ endIndex
  → 检查 cache 中缺失哪些行
  → 批量向后端请求：/api/virtuallist/items?offset=X&limit=50
  → 写入 Map 缓存（key=行号，value=数据）
```

**缓存策略**：
- 演示版：Map 无限增长（适合 Demo）
- 生产版：LRU 缓存（只保留最近 N 行）

## 5. 定高 vs 动态高

### 定高（本 Demo）
- 实现简单，startIndex/endIndex 直接计算
- 适合日志、表格等等高场景

### 动态高（每行高度不同）
- 需要额外维护 `positions` 数组存储每行的 `top` 和 `height`
- 首次渲染使用估算高度，渲染后用 `ResizeObserver` 测量真实高度并更新
- 查找 startIndex 用二分搜索

## 6. 生产级实现

实际项目通常使用成熟库：

| 库 | 特点 | 适用 |
|---|---|---|
| `react-virtualized` | 功能最全，支持表格、网格 | 复杂场景 |
| `react-window` | 轻量版，API 简洁 | 简单列表 |
| `@tanstack/virtual` | 框架无关，最灵活 | 通用 |
| `antd Table` 虚拟滚动 | 直接集成到 Table | Ant Design 项目 |

## 7. 性能优化要点

| 优化点 | 说明 |
|---|---|
| `React.memo` | 单行组件用 memo 避免重渲染 |
| `key` 稳定 | 用行号作 key，不用数组索引 |
| AbortController | 快速滚动时取消已过时的请求 |
| LRU 缓存 | 避免缓存无限增长吃内存 |
| ResizeObserver | 动态监听容器高度变化 |

## 8. 面试追问

**Q: 虚拟列表如何处理"跳转到第 N 行"？**  
A: `container.scrollTop = N * rowHeight`，然后触发 onScroll，重新计算 startIndex/endIndex 即可。

**Q: 动态高度虚拟列表如何实现？**  
A: 维护 positions 数组，每项存 { top, height }。初始用估算高度，渲染后用 ResizeObserver 测量并更新，同时修正后续行的 top。查 startIndex 用二分搜索。

**Q: 如何避免快速滚动时的白屏？**  
A: 1. 增大 buffer（overscan）；2. 预测滚动方向，提前拉取数据；3. placeholder 骨架屏（比空白好看）。

**Q: 百万行数据后端性能怎么保证？**  
A: 本演示后端根据 index 确定性生成数据，O(1)，无 DB 查询。生产中对于时序数据可用 Clickhouse/ES offset+limit，对随机数据建议 keyset pagination（游标分页）。
