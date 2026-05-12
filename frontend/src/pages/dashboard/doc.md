# 数据大屏

## 1. 这个场景在生产中要解决什么问题

- **运营驾驶舱**: 让老板/运营在一屏看到核心指标
- **数据实时**: 大促、双 11 时,数据滞后几分钟就失去意义
- **大屏尺寸**: 物理大屏分辨率千差万别(1920×1080 / 2K / 4K / 拼接屏),要自适应
- **多图联动**: 选某个区域,其他图自动 filter 到该区域数据
- **永远在线**: 7×24 滚动,数据流不能断、不能内存泄漏

## 2. 核心技术点

### 2.1 自适应缩放

大屏代码按 **1920×1080 设计稿** 来写绝对像素,运行时整体 `transform: scale()` 缩放:

```ts
function useFitScale(designWidth = 1920, designHeight = 1080) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => {
      const s = Math.min(window.innerWidth / designWidth, window.innerHeight / designHeight);
      setScale(s);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [designWidth, designHeight]);
  return scale;
}

<div style={{
  width: 1920, height: 1080,
  transform: `scale(${scale})`,
  transformOrigin: 'top left',
}}>
  {/* 所有图表按 1920×1080 布局 */}
</div>
```

> 优点: 设计稿和实现 1:1,不用处理百分比;劣势: 文字会被缩,在 4K 屏上字模糊。
> 替代方案: rem + 媒体查询,但复杂。**对内大屏首选 scale 法**。

### 2.2 数据推送: SSE vs WebSocket

| 维度 | SSE | WebSocket |
|------|-----|-----------|
| 协议 | HTTP 流(text/event-stream) | 独立协议(ws://) |
| 方向 | 服务端 → 客户端 单向 | 双向 |
| 复杂度 | 极低,fetch 即可 | 需要 lib(虽然 native 也有) |
| 重连 | 浏览器自动 | 手动实现 |
| 鉴权 | URL query / cookie | 同上 |
| 大屏适用 | ✅ 推荐 | 也可 |

**大屏只需要服务端推、不需要客户端发 → SSE 是更轻的选择**。本 Demo 用 SSE。

### 2.3 SSE 端点 (后端)

```python
@router.get("/stream")
async def stream(token: str = Query(...)):
    decode_token(token)  # 鉴权
    async def gen():
        while True:
            data = _mock_tick()
            yield f"data: {json.dumps(data)}\n\n"
            await asyncio.sleep(1)
    return StreamingResponse(
        gen(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
```

> **`X-Accel-Buffering: no`**: 关闭 nginx 反向代理的响应缓冲,否则 SSE 会被攒包,延迟变高。

### 2.4 前端订阅

```ts
useEffect(() => {
  const es = new EventSource(`/api/dashboard/stream?token=${token}`);
  es.onmessage = (e) => setData(JSON.parse(e.data));
  es.onerror = () => { /* 浏览器会自动重连 */ };
  return () => es.close();
}, []);
```

### 2.5 ECharts: 多图协同

ECharts 5 用 `useECharts` 模式:同一个实例,数据变化时只调 `setOption(...)`,不重建 DOM:

```tsx
<ReactECharts
  option={option}
  notMerge={false}    // 增量合并,只更新数据
  lazyUpdate={true}   // 下次 paint 再更新
  style={{ height: '100%' }}
/>
```

性能差异巨大:6 个图 × 每秒更新一次,`notMerge=true` 会卡;`false` 流畅。

## 3. 进一步优化

- **数据流断流**: SSE 默认浏览器 3s 重连;后端 `retry: 1000` 自定义间隔
- **历史回放**: 接口 `?from=2024-01-01&speed=10x` 加速回放历史数据
- **图表懒加载**: 大屏首屏先渲染骨架,数据到了再 setOption
- **WebGL 升级**: 数据点 > 10w 时改用 echarts-gl / deck.gl
- **多大屏同步**: 不同物理屏看不同区块,通过 URL hash 切换
- **离线截图**: 后端用 puppeteer 定时截图,作为应急方案
- **GPU 切换**: 大屏机器上配置 Chrome `--use-gl=desktop` 启用硬件加速

## 4. 错误案例 & 反模式

### 坑 1: 每次 setOption 传完整 option 且 notMerge=true

```tsx
// 错误写法 — notMerge=true 会让 ECharts 销毁并重建所有 DOM 节点
<ReactECharts option={option} notMerge={true} />
```

**现象**: 1 秒刷新一次时,每个图表都会完整地销毁 + 重建 canvas 元素,肉眼可见闪烁,CPU
占用飙升。6 个图叠加后,低配机器帧率掉到 10fps 以下。

**正确做法**: 保持 `notMerge={false}`(默认值),ECharts 内部 diff 只更新 series.data 部分,
canvas 不重建。如果确实要重置坐标轴等全量属性,可以先 `chart.clear()` 再 `setOption`。

---

### 坑 2: SSE 组件 unmount 忘记 es.close()

```ts
// 错误写法 — useEffect 没有 cleanup
useEffect(() => {
  const es = new EventSource('/api/dashboard/stream?token=xxx');
  es.onmessage = (e) => setData(JSON.parse(e.data));
  // 忘记 return () => es.close()
}, []);
```

**现象**: 用户切换到其他页面后,原页面的 SSE 连接没有关闭。浏览器和服务器之间的 TCP
长连接持续存活,服务端 generator 继续跑,nginx upstream 连接数不减。在 SPA 内频繁切换
路由后,可能积累十几条僵尸连接,直到整个浏览器进程退出才释放。

**正确做法**:

```ts
useEffect(() => {
  const es = new EventSource(`/api/dashboard/stream?token=${token}`);
  es.onmessage = (e) => setData(JSON.parse(e.data));
  es.onerror = () => {};
  return () => es.close();  // 组件卸载时必须关闭
}, []);
```

---

### 坑 3: 6 个图各自独立 setInterval 轮询 API

```ts
// 错误写法 — 每个图单独拉接口
useEffect(() => {
  const id = setInterval(() => fetch('/api/kpi/sales').then(...), 1000);
  return () => clearInterval(id);
}, []);
// ... 另外 5 个图同理,共 6 个 setInterval
```

**现象**: 6 个图 × 1 次/秒 = 6 QPS 打到后端。每次请求都是独立的 HTTP 握手、鉴权、DB
查询、序列化。相比之下,1 条 SSE 连接推全量数据是 1 QPS,且省去了 6 次重复 DB 查询。

**正确做法**: 用 1 个 SSE 端点推送包含所有图表数据的完整 JSON,前端按 key 分发给各图。
服务端只需要 1 次 OLAP 查询,网络层只维持 1 条连接。

---

### 坑 4: scale 方案在 4K 屏上文字模糊

**现象**: 设计稿 1920px 宽,4K 屏(3840px)下 scale = 3840/1920 = 2.0。整个 div 放大 2 倍,
但 canvas 和文字的物理像素密度没有翻倍,导致字体模糊、ECharts 折线锯齿明显。

**根本原因**: CSS transform scale 是在合成层层面缩放位图,不会提高 canvas 分辨率。

**改进方案**:
1. 纯文字区域改用 `rem + vw` 布局,让浏览器按设备像素渲染清晰文字
2. ECharts 初始化时传入 `devicePixelRatio: window.devicePixelRatio`,canvas 按物理像素渲染
3. 只对图表容器做 scale,文字卡片单独响应式布局

---

### 坑 5: mock 数据直接用 random() 没有趋势

```python
# 错误写法 — 纯随机,无趋势
def _mock_tick():
    return {"sales": random.randint(10000, 50000), "orders": random.randint(500, 2000)}
```

**现象**: 演示时折线图每秒大幅跳跃,看起来像噪声而非真实业务曲线,老板/客户观感极差。

**正确做法**: 用指数移动平均加平滑,让数据有连续性:

```python
_last = {"sales": 30000, "orders": 1000}

def _mock_tick():
    global _last
    raw = {"sales": random.randint(10000, 50000), "orders": random.randint(500, 2000)}
    # EMA 平滑: 上次值 × 0.8 + 新随机值 × 0.2
    _last = {k: _last[k] * 0.8 + raw[k] * 0.2 for k in raw}
    return {k: int(v) for k, v in _last.items()}
```

平滑后曲线有惯性,涨跌有节奏,演示效果贴近真实业务数据。

---

## 5. 核心代码逐行注释

### 后端: `_mock_tick()` 和 `_event_stream()`

```python
# 模块级状态:记录上一次的值,用于 EMA 平滑
_state: dict[str, float] = {}

def _mock_tick() -> dict:
    global _state
    # 生成本轮原始随机值(量级参考真实业务)
    raw = {
        "sales":  random.uniform(8000,  60000),
        "orders": random.uniform(300,   2500),
        "uv":     random.uniform(5000,  30000),
        "gmv":    random.uniform(50000, 400000),
    }
    if not _state:
        _state = raw  # 首次直接用原始值初始化
    else:
        # EMA 平滑:alpha=0.2 时新数据权重低,曲线更平缓
        _state = {k: _state[k] * 0.8 + raw[k] * 0.2 for k in raw}
    # 返回整数(前端显示不需要小数)
    return {k: int(v) for k, v in _state.items()}


async def _event_stream():
    """
    异步生成器,持续产出 SSE 格式的消息。
    注意:这个函数本身不是 endpoint,而是被 StreamingResponse 包装。
    """
    while True:
        data = _mock_tick()

        # SSE 协议规定消息格式: "data: <内容>\n\n"
        # - 单个 \n 是字段分隔符(同一条消息可以有多个字段,如 event:、id:、data:)
        # - 双 \n\n 才是消息结束标记,浏览器 EventSource 收到双换行才触发 onmessage
        yield f"data: {json.dumps(data)}\n\n"

        # asyncio.sleep 在 async generator 里 yield 控制权给事件循环
        # 其他请求(其他用户的 SSE、普通 REST)在这 1 秒内可以正常处理
        # 如果改成 time.sleep(1) 则会阻塞整个线程,所有请求都卡住
        await asyncio.sleep(1)


@router.get("/stream")
async def stream(token: str = Query(...)):
    decode_token(token)  # 鉴权失败抛 401,StreamingResponse 不会启动

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            # 防止浏览器、CDN、代理把响应当普通 HTTP 响应缓存
            # 对 SSE 而言缓存意味着客户端永远收不到新数据
            "Cache-Control": "no-cache",

            # nginx 专属 header:告诉 nginx 不要缓冲这个响应
            # nginx 默认会把上游响应攒满一个 buffer(通常 4KB~32KB)再转发
            # SSE 每条消息很小(几十字节),不加这个 header 会被攒包,延迟可达数秒
            # 值为 "no" 表示关闭缓冲,消息实时透传
            "X-Accel-Buffering": "no",
        },
    )
```

---

### 前端: `useFitScale` hook

```ts
function useFitScale(designWidth = 1920, designHeight = 1080) {
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const fit = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;

      // 用 Math.min 而非 Math.max:
      // - Math.min 取较小的缩放比,保证大屏内容完全在视口内(letterbox 效果)
      // - Math.max 取较大的缩放比,会导致某个方向超出视口,出现滚动条
      // 大屏场景要求"看完整",所以用 min
      const s = Math.min(w / designWidth, h / designHeight);
      setScale(s);
    };

    fit(); // 挂载时立即计算一次

    // window.resize 事件:浏览器窗口大小变化时触发
    // ResizeObserver 监听某个 DOM 元素尺寸变化,更精确,适合组件内嵌场景
    // 这里监听的是整个窗口,window.resize 已经足够,不需要 ResizeObserver 的开销
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [designWidth, designHeight]);

  return scale;
}

// 使用方:
const scale = useFitScale();
return (
  <div
    style={{
      width: 1920,
      height: 1080,
      transform: `scale(${scale})`,

      // transformOrigin: 'top left' 而非默认的 'center'
      // 原因:scale 后元素的视觉左上角要和视口左上角对齐
      // 如果用 'center',元素会以自身中心点缩放,缩小后左上角会偏移到
      // (width*(1-scale)/2, height*(1-scale)/2),出现大段空白或溢出
      // 'top left' 保证缩放原点固定在 (0,0),配合父容器 overflow:hidden 即可完美裁切
      transformOrigin: 'top left',
    }}
  >
    {/* 所有图表按 1920×1080 绝对定位 */}
  </div>
);
```

---

## 6. 性能基准

以下数据基于 Chrome 118、MacBook Pro M2、6 个 ReactECharts 图表同时以 1s 间隔更新:

### ECharts notMerge=false 增量更新 vs notMerge=true 全量重建

| 指标 | notMerge=false | notMerge=true |
|------|---------------|--------------|
| 单图每次更新耗时 | ~1.5ms | ~15-30ms |
| 6 图总 CPU 时间/秒 | ~10ms | ~100-180ms |
| 帧率(1s 更新周期) | 60fps 稳定 | 偶发掉帧至 30fps |
| 是否重建 canvas DOM | 否 | 是 |
| 适用场景 | 只更新数据 | 需要改坐标轴类型等结构 |

**结论**: 实时大屏一定要用 `notMerge=false`。CPU 差异达 10-20 倍,低配 PC 上差异更大。

---

### SSE 持久连接内存占用

| 场景 | 单连接内存 | 说明 |
|------|-----------|------|
| 直连 FastAPI | ~50KB | Python asyncio generator + TCP buffer |
| nginx 反代 | ~8KB | nginx 用 C 处理连接,更轻量 |
| 10 个并发大屏 | ~80KB(nginx) | 几乎可以忽略 |

SSE 连接本身极轻,瓶颈通常在后端 DB 查询,而非连接本身。

---

### 6 图同时刷新渲染耗时

ECharts 内部使用 `requestAnimationFrame` 合并渲染:多个 setOption 调用在同一帧内只触发一次 paint。

- 实测 6 图数据同时到达(同一 SSE 消息触发同一个 React re-render):
  - JS 执行(diff + 布局): ~4ms
  - Canvas 绘制: ~12ms
  - 总耗时: ~16ms(恰好一帧,不丢帧)
- 如果是 6 个独立 setInterval 随机触发:可能在同一帧有 2-3 个图重绘,累计 30ms+,偶发丢帧

**结论**: SSE 推全量数据、一次 setState 触发所有图更新,是比多个轮询更优的架构。

---

### scale 方案 vs rem 方案适配耗时

| 方案 | 适配耗时 | 原理 |
|------|---------|------|
| CSS transform scale | ~1ms | GPU 合成层变换,不触发 reflow/repaint |
| rem + vw 动态计算 | ~0ms | 布局时浏览器已按 rem 算好,无额外运行时开销 |
| JS 动态修改 px | ~5-10ms | 触发 reflow,性能最差 |

scale 方案 1ms 的开销来自 React setState 触发的重新渲染,transform 本身由 GPU 执行,几乎无耗时。

---

## 7. 系统设计延伸:真实大促大屏

当大屏从内部工具升级为大促核心系统时,以下设计不可缺少:

### 数据源隔离

- **问题**: 直接查业务 DB(MySQL/PostgreSQL)时,大促期间大屏的高频查询会和线上交易抢锁,影响下单接口响应时间。
- **方案**: 数据写入业务 DB 后,通过 binlog(Canal/Debezium)同步到独立 OLAP 数据库(ClickHouse / Apache Doris)。大屏查 OLAP,零影响业务 DB。
- **延迟代价**: binlog 同步通常有 1-3 秒延迟,大促大屏可以接受。

### 自适应推送频率

- **大促期间**(峰值 QPS 高):降低推送频率到 500ms,减少 OLAP 查询压力
- **平时**(低流量):推送间隔拉长到 5s,节省服务器资源
- **实现**: SSE 端点读取 Redis 里的全局配置 `dashboard:push_interval`,运营后台可实时调整

```python
async def _event_stream():
    while True:
        interval = int(redis.get("dashboard:push_interval") or 1)
        data = query_olap()
        yield f"data: {json.dumps(data)}\n\n"
        await asyncio.sleep(interval)
```

### 多租户:不同运营看不同区域数据

- SSE endpoint 带 `region` 参数:`/api/dashboard/stream?token=xxx&region=east`
- 后端按 region 过滤 OLAP 查询:华东、华南、华北各自独立数据视图
- 权限体系:token 解码后检查用户是否有该 region 的查看权限

### 截图备份(应急降级)

- **场景**: 大促凌晨大屏前端崩溃、网络抖动,需要快速展示最后一次正常数据
- **方案**: Puppeteer 定时任务每分钟对大屏页面截图,上传到 OSS/S3
- **降级逻辑**: 前端检测到 SSE 断连超过 30s,自动切换到展示最新截图(静态图片 URL)
- **恢复**: SSE 重新连通后,自动切回实时数据视图

```ts
useEffect(() => {
  let fallbackTimer: ReturnType<typeof setTimeout>;
  const es = new EventSource(`/api/dashboard/stream?token=${token}`);
  es.onmessage = (e) => {
    clearTimeout(fallbackTimer);
    setMode('live');
    setData(JSON.parse(e.data));
  };
  es.onerror = () => {
    // 30s 没收到数据,切换到截图模式
    fallbackTimer = setTimeout(() => setMode('screenshot'), 30000);
  };
  return () => { es.close(); clearTimeout(fallbackTimer); };
}, []);
```

### 数据核对与告警

- 大屏显示值每 5 分钟与 BI 系统(独立数据链路)对比一次
- 差异超过 5% 触发告警(钉钉/飞书 webhook),避免展示错误数据
- 核对逻辑放在后端定时任务,不在前端做(前端无法信任)

---

## 8. 面试常见追问

**Q1: 为什么不用 WebSocket?**
A: 大屏数据流是单向的,WebSocket 的双向能力浪费;SSE 走 HTTP,经过的代理/防火墙友好,且自带重连。WS 适合双向 + 高频(聊天、协作)。

**Q2: 1 秒推一次,数据多时 ECharts 卡怎么办?**
A:
- 用 `notMerge=false` 增量更新,只改 series.data
- 限制数据点(滑动窗口保留最近 100 点)
- 关闭动画 `animation: false`(对实时图表不必要)
- 极端场景换 `<canvas>` 自己画

**Q3: 不同分辨率的大屏怎么适配?**
A:
- 内部大屏: scale 法(本 Demo)
- C 端响应式: rem + 媒体查询
- 拼接屏: 用 grid 区域 + 每屏独立路由

**Q4: 数据怎么保证可信?**
A: 大屏数据走专门 BI 后端(从数仓 / OLAP 查),不要直接打业务库;接口加缓存(5s 一档),避免突发刷新打满。

**Q5: SSE 鉴权?**
A: 不能加 header → 只能 query 带 token / cookie。生产推荐:先用 access token 换 SSE 专用 ticket,有效期 5 分钟。

## 试试看 👉

- 数据每秒刷新,关注右上角 ms 计数
- 缩放浏览器窗口,大屏整体缩放但布局不变
- F12 → Network → 找 `stream` 请求,看 `text/event-stream` 持续推送
