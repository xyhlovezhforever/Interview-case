# 前端水印（三件套）

## 1. 在什么场景下需要水印

| 场景 | 目的 | 推荐手段 |
|---|---|---|
| 后台管理系统 / 内部文档 | 截图泄露时能溯源到操作人 | 可见水印（页面平铺）|
| 用户上传 / 下载图片 | 防止图被外传后无法追责 | 盲水印（肉眼不可见）|
| 报表导出 PNG/PDF | 合同/订单防伪 | 导出时在 Canvas/PDF 上烙印 |

⚠️ 任何**纯前端**水印都能被有经验的用户绕过（改 JS、关掉 JS、截屏）。前端水印 = **威慑** + **溯源辅助**，不是真安全屏障。真正防泄密必须叠加服务端审计（谁、什么时间、看了哪条数据）。

## 2. 子区 A：可见水印 + 防删除

### 实现思路

```ts
1) Canvas 离屏画一块「水印瓦片」（旋转 -22°、低透明度、文字）
2) toDataURL 拿到 PNG，作为 div 的 background-image，repeat 平铺
3) 把 div 绝对定位 inset:0，pointer-events:none（不影响交互）
4) MutationObserver 监听水印宿主节点的 childList + 自身 attributes
   被删 / 被改 display:none → 立刻重建
```

### 局限和绕过手段

| 攻击 | 防御 |
|---|---|
| Devtools 删除节点 | MutationObserver 自动重建（本 demo 演示）|
| Devtools 改 z-index / opacity | 监听 attributes 重建 |
| 改源代码直接 disconnect observer | 没法防（用户拿到了 JS 控制权）|
| 直接截屏 | 没法防（截屏会包含水印） |
| 把整个 watermark `<div>` 父节点替换 | 把 observer 监听放到 document.body 上可以缓解 |

### 关键代码

```ts
const observer = new MutationObserver((mutations) => {
  for (const m of mutations) {
    if (m.type === 'childList') {
      for (const removed of m.removedNodes) {
        if (removed === watermarkNode) rebuild();
      }
    }
    if (m.type === 'attributes' && m.target === watermarkNode) {
      rebuild();
    }
  }
});
observer.observe(container, { childList: true });
observer.observe(watermarkNode, { attributes: true, attributeFilter: ['style', 'class'] });
```

## 3. 子区 B：Canvas 盲水印 (LSB)

### LSB 是什么

每个像素 RGBA 分量是 0~255，**最低有效位（LSB）** 修改后视觉上几乎看不出（颜色差 1/255）。我们就用 R 通道的 LSB 来藏 bit 流：

```
原 R: 11010110     → 想存 bit=1 → 11010111
原 R: 11010110     → 想存 bit=0 → 11010110
```

8 个像素藏一字节。本 demo 的格式：

```
[32 bit 长度 header] [payload bytes × 8 bit]
```

### 为什么必须 PNG 不能 JPEG

- PNG 是**无损**压缩 → 像素值完整保留 → LSB 还在
- JPEG 是**有损**压缩（DCT + 量化 + Huffman）→ 像素值会变 → LSB 全乱

抗压缩的方案：**DCT 域水印**——把图像分成 8×8 块做 DCT，在中频系数上写 bit。压缩本身也是动 DCT 系数，但中频更稳。代码量大很多，不在本 demo 里实现。

### 局限

- 用户裁剪/缩放图片 → 像素位置变 → 解码失败
- 加随机噪声 → LSB 被打乱
- 真正鲁棒水印用 DWT/DCT + 容错码，工业方案如 [blind-watermark](https://github.com/guofei9987/blind_watermark)

### 关键代码

```ts
export function embedWatermark(imageData: ImageData, payload: string) {
  const bytes = new TextEncoder().encode(payload);
  let bitIndex = 0;
  // 先写 32 bit 长度
  for (let i = 31; i >= 0; i--) writeBit(imageData, bitIndex++, (bytes.length >> i) & 1);
  // 再写 payload
  for (const b of bytes) {
    for (let i = 7; i >= 0; i--) writeBit(imageData, bitIndex++, (b >> i) & 1);
  }
}

function writeBit(data: ImageData, idx: number, bit: number) {
  const pos = idx * 4; // R 通道偏移
  data.data[pos] = (data.data[pos] & 0xfe) | bit;
}
```

## 4. 子区 C：导出含水印 PNG / PDF

### 流程

```mermaid
flowchart LR
  D[DOM 区域] -- html2canvas --> C[Canvas]
  C -- 叠加水印文字 --> C2[含水印 Canvas]
  C2 -- toDataURL --> P[PNG 下载]
  C2 -- jsPDF.addImage --> F[PDF 下载]
```

### html2canvas 注意点

- 跨域图片：`crossOrigin = 'anonymous'` 且服务端响应有 CORS 头，否则 Canvas 被污染、toDataURL 报错
- 性能：复杂页面截图耗时几百 ms，要 `scale: 2` 才能在高清屏上锐利，但内存翻 4 倍
- 不支持：CSS 滤镜、部分 transform，复杂动画时建议先冻结

### jsPDF 注意点

- PDF 内嵌 PNG 体积大，长报表导出 5MB+ 很常见。可以分页：每页一个截图块
- 中文字体：jsPDF 默认不带中文，要 `addFileToVFS` 注入字体或者干脆走"图片塞 PDF"思路（本 demo）

## 5. 怎么把三种水印联动起来

最佳实践：

1. **页面级**：可见水印 + 防删除（拦小白、警示心理压力）
2. **资源级**：图片上传到 OSS 前服务端打盲水印（前端只演示）
3. **导出级**：html2canvas/jsPDF 自动烙印
4. **审计级**：每次「下载」「截图按钮」「右键」都打点上报（最重要）
