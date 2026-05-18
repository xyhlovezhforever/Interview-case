# Canvas 图片编辑器

## 1. 这个场景在生产中要解决什么

- 用户头像裁剪、社区上传图标注、客服工单截图加箭头
- 报表导出加水印、PDF 渲染前预览
- 直播/会议截图后编辑

技术核心：**裸 Canvas API + ImageData 像素操作 + 命令模式管理历史**。

## 2. Canvas 渲染的两层结构

本 demo 用了**双 canvas 叠加**：

```
┌─────────────────────────┐
│ overlay  (绝对定位最上) │  ← 接收鼠标事件、画"预览"内容（箭头拖拽中的虚线）
├─────────────────────────┤
│ base                    │  ← 图片本体、画笔轨迹、最终合成
└─────────────────────────┘
```

为什么分两层：
- 画笔可以直接在 base 上画（即时合成，省内存）
- 箭头需要拖拽中显示「预览」，松开才落定 → 放在 overlay，松开瞬间擦掉 overlay + 合成到 base
- 选区/裁剪框也适合放 overlay（不污染像素）

> Photoshop 的图层是更复杂的版本：每个对象一层，导出时合并。本 demo 选了**即时合成**，简单但牺牲了"事后改某个元素属性"的能力。

## 3. 变换：旋转 / 裁剪

### 旋转 90°/180°

```ts
function rotate(canvas, deg) {
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const tmp = document.createElement('canvas');
  tmp.width = canvas.width; tmp.height = canvas.height;
  tmp.getContext('2d').putImageData(data, 0, 0);

  const swap = deg === 90 || deg === -90;
  canvas.width = swap ? data.height : data.width;
  canvas.height = swap ? data.width : data.height;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(tmp, -tmp.width / 2, -tmp.height / 2);
}
```

任意角度旋转（非 90 倍数）会有锯齿/插值损失，工业方案要做反走样、或者只在最终导出时一次性应用旋转矩阵。

### 居中裁剪

```ts
const data = ctx.getImageData(x, y, cropW, cropH);
canvas.width = cropW; canvas.height = cropH;
ctx.putImageData(data, 0, 0);
```

## 4. 像素操作：亮度 / 对比度 / 滤镜

`getImageData` 返回 `Uint8ClampedArray`（自动 clamp 到 0~255），每 4 字节是一个像素的 RGBA：

```ts
for (let i = 0; i < data.data.length; i += 4) {
  const r = data.data[i];
  const g = data.data[i + 1];
  const b = data.data[i + 2];
  // ...
}
```

### 亮度

最简单：`R/G/B + delta`。`Uint8ClampedArray` 自动夹到 0~255，不会溢出。

### 对比度（经典公式）

```
factor = (259 × (C + 255)) / (255 × (259 − C))    # C ∈ [-255, 255]
R' = factor × (R − 128) + 128
```

以 128 为中心拉伸，C>0 增强对比度，C<0 减弱。

### 滤镜：灰度 / 复古（sepia） / 反色

- **灰度**：`Y = 0.299R + 0.587G + 0.114B`（ITU-R BT.601 加权，符合人眼对绿色更敏感）
- **复古**：固定 3×3 矩阵，每个新通道是 RGB 的加权和
- **反色**：`255 − x`

### CSS filter vs Canvas filter vs 像素操作

| 方案 | 代价 | 是否真改像素 |
|---|---|---|
| `<img style="filter: grayscale">` | 几乎为零（GPU 合成） | 否，导出时还是原图 |
| `ctx.filter = 'grayscale(100%)'` + drawImage | 中等 | 是，写入像素，但浏览器实现不全（Safari）|
| 自己 `getImageData` + 算 | 重（CPU 逐像素） | 是，跨浏览器一致 |

**导出场景必须真改像素**（CSS filter 不会落到 PNG），所以本 demo 走像素操作。性能瓶颈出现在 4K 图（800 万像素 × 4 通道），实际项目可以扔到 Worker 或 OffscreenCanvas。

## 5. 标注：画笔 / 箭头 / 文字

### 画笔（PencilBrush 等价实现）

监听 `pointermove`，每两个事件之间画一条线段：

```ts
ctx.beginPath();
ctx.moveTo(lastX, lastY);
ctx.lineTo(x, y);
ctx.stroke();
```

`lineCap='round'` + `lineJoin='round'` 让笔触圆润。

> 进阶：用贝塞尔曲线平滑（每 3 个点画一段二次贝塞尔），手感更顺。

### 箭头

= 一条直线 + 末端三角形：

```ts
const angle = Math.atan2(y2 - y1, x2 - x1);
ctx.lineTo(x2 - headLen * cos(angle - π/6), ...);
ctx.lineTo(x2 - headLen * cos(angle + π/6), ...);
```

实时预览阶段画在 overlay（鼠标移动时不断 clearRect + 重画），抬起时把最后一次画到 base、清空 overlay。

### 文字

`ctx.fillText(str, x, y)` 一行搞定。但记住：

- Canvas 没有「文字编辑」概念，落下去就是像素，不能再选中修改
- 要做"可编辑文字"必须维护对象模型（Fabric.js 这样做）

## 6. 撤销 / 重做（命令模式 vs 快照）

| 方案 | 优点 | 缺点 |
|---|---|---|
| **命令模式**（保存"做了什么"，undo 时反向执行） | 内存省 | 不可逆操作（滤镜）实现复杂 |
| **历史快照**（每次操作保存一张 ImageData） | 实现简单、绝对可回退 | 内存大：800×600 RGBA ≈ 1.9 MB/帧 × 30 帧 ≈ 60 MB |

本 demo 选**历史快照**（最多 30 帧，超过 shift 掉最旧的）。生产里：

- **混合方案**：高频小操作（画笔每一笔）合并入栈；变换/滤镜单独入栈
- **延迟入栈**：滑块拖动期间不入栈，松开 (`onChangeComplete`) 才入栈 — 本 demo 已实现

```mermaid
flowchart LR
  U[操作] -- ImageData snapshot --> US[undoStack]
  US -- pop --> CUR[当前帧]
  CUR -- redo 时 --> RS[redoStack]
  RS -- redo --> US
  US -- 满 30 帧 --> SHIFT[(丢弃最旧)]
```

## 7. 导出 + 联动水印场景

- `canvas.toDataURL('image/png')` 输出无损 PNG（保留 LSB → 可在 `/watermark` 解码盲水印）
- `canvas.toDataURL('image/jpeg', 0.92)` 输出 JPEG，体积更小但有压缩

「含水印导出」按钮：拷贝当前 canvas 到离屏 canvas → 叠加旋转文字水印 → 导出。这正好复用 `/watermark` 子区 C 的思路。

## 8. 性能优化清单（面试加分）

1. **`willReadFrequently: true`**：调用 `getContext('2d', { willReadFrequently: true })`，告诉浏览器经常 `getImageData`，会用 CPU backend，减少 GPU↔CPU 来回
2. **OffscreenCanvas + Worker**：滤镜计算扔到 Worker，主线程不卡
3. **WebGL/WebGPU**：GLSL fragment shader 做滤镜，4K 图也能 60fps
4. **下采样预览**：编辑过程用小图，导出时再对原图应用同样参数
