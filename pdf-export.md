# 报告 PDF / HTML / MD 导出原理与实现

> 位置：`src/components/aiChat/MarkDownText.vue`
> 涉及函数：`downloadAsMd` / `downloadAsHtml` / `downloadAsPdf` / `buildReportHtml`

## 一、为什么不用 jsPDF？

最初尝试过 `jsPDF + html2canvas` 方案，把渲染好的 markdown DOM 截图后写入 PDF。实际遇到三个问题：

1. **跨域图片整张白屏** —— `html2canvas` 使用 `canvas.drawImage()` 读取像素，跨域图（如 `http://192.168.0.15:8090/static/charts/*.png`）会污染 canvas，连带文字一起渲染失败
2. **`useCORS: true` 不起作用** —— 图片服务端没有返回 `Access-Control-Allow-Origin` 头
3. **文字变成图片，无法搜索/复制**，PDF 体积也大

因此放弃截图方案，改用**浏览器原生打印能力**导出 PDF。

## 二、当前方案：浏览器原生打印

### 整体流程

```
markdown 文本
    │
    ▼  md.render()
HTML 片段
    │
    ▼  buildReportHtml() 套样式
完整 HTML 文档（含 @media print 分页 CSS）
    │
    ▼  写入隐藏 <iframe>
浏览器解析 → 加载图片 → 完成布局
    │
    ▼  iframe.contentWindow.print()
浏览器原生打印对话框
    │
    ▼  用户选「另存为 PDF」
浏览器内置虚拟打印机直接写 PDF 文件到磁盘
```

### 关键代码（精简版）

```ts
const downloadAsPdf = (file: DocumentFileItem) => {
  const title = nextReportName()
  const html = buildReportHtml(file, { withPrintButton: false, title })

  // 1. 创建隐藏 iframe
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(iframe)

  // 2. 写入完整 HTML 文档
  const doc = iframe.contentDocument!
  doc.open(); doc.write(html); doc.close()

  // 3. 等所有图片加载完（最多 5 秒）
  const waitImages = () => Promise.race([
    Promise.all([...doc.images].map(img =>
      new Promise<void>(r => {
        if (img.complete) return r()
        img.onload = img.onerror = () => r()
      })
    )),
    new Promise<void>(r => setTimeout(r, 5000))
  ])

  // 4. 调用 print()
  iframe.addEventListener('load', async () => {
    await waitImages()
    iframe.contentWindow!.focus()
    iframe.contentWindow!.print()
    setTimeout(() => iframe.remove(), 1000)
  }, { once: true })
}
```

## 三、原理分层解析

### 1. 渲染层：markdown → HTML

- 用项目里已有的 `markdown-it` 把 markdown 文本转成 HTML 字符串
- `buildReportHtml()` 在外层包上 `<!DOCTYPE html>` + `<head>` + 样式表，得到一份**完整且独立的 HTML 文档**
- 这份文档不依赖项目里任何 CSS，单独打开也能正确显示（HTML 下载就是直接保存它）

### 2. 容器层：隐藏 iframe

为什么用 iframe，不直接 `window.print()`？

| 直接 print | iframe print |
|-----------|--------------|
| 会把当前页面也打印进去 | 只打印 iframe 内容 |
| 当前页样式干扰 | 完全隔离 |
| 难以临时关掉打印按钮等 UI | 写入的 HTML 没有这些 |

iframe 设为 `width:0;height:0;visibility:hidden`——用户看不到，但浏览器照常渲染。

### 3. 等待图片加载

`iframe.load` 事件触发时，文档已解析完，但图片可能还在请求。如果在图片加载前 `print()`，PDF 里图片会缺失。

策略：遍历 `doc.images`，对每张图监听 `load`/`error`，全部完成才打印。加 5 秒超时兜底——某张图始终无响应也不能卡死。

### 4. `@media print` 控制分页

屏幕上看是一份长 HTML，打印时怎么变成 A4 多页？靠 CSS：

```css
@media print {
  @page { size: A4; margin: 12mm; }              /* 纸张尺寸+边距 */

  html, body { font-size: 12px; line-height: 1.5; } /* 缩小整体字号 */

  img {
    max-width: 100% !important;
    max-height: 200mm !important;                /* 防止单张图占整页 */
    page-break-inside: avoid;
  }

  pre, blockquote, table { page-break-inside: avoid; } /* 不拦腰切开 */
  pre { white-space: pre-wrap; word-break: break-word; } /* 代码自动换行 */

  h1, h2, h3 { page-break-after: avoid; }        /* 标题不在页底 */
  p, li { orphans: 3; widows: 3; }               /* 段落首尾至少 3 行 */
}
```

`@media print` 只在打印渲染时生效，不影响屏幕显示。

浏览器拿到这些规则后，自己计算每行该落到哪页——这就是「分页」的本质。

### 5. 输出层：浏览器虚拟打印机

打印对话框里有两种选项：

| 选项 | 来源 | 工作方式 |
|------|------|----------|
| **另存为 PDF**（推荐） | Chrome/Edge 内置 | 浏览器自己把打印渲染结果序列化为 PDF，文字保留为可选中文本 |
| **Microsoft Print to PDF** | Windows 系统级 | 走系统打印队列，先生成位图再合成 PDF，文字变成图片，文件大 |

测试中 Microsoft Print to PDF 偶尔出现「文件已损坏」的弹窗，原因是页数多/路径含中文时系统打印服务会失败。**推荐用户选「另存为 PDF」**。

## 四、跨域图片为什么这里没问题？

| 场景 | 是否需要 CORS |
|------|---------------|
| `<img src="跨域图">` 显示 | 否，浏览器允许 |
| `canvas.drawImage(img)` 读像素 | 是，否则污染 canvas |
| 打印渲染 | 否，按显示处理 |

我们的方案是「显示」而非「读像素」，所以跨域图能正常出现在 PDF 里。这是 jsPDF + html2canvas 方案做不到的。

## 五、文件命名

三种导出共用一个计数器，跨会话持久化：

```ts
const REPORT_BASE_NAME = 'HVAC 系统数据分析报告'
const REPORT_COUNTER_KEY = 'hvac_report_counter'

const nextReportName = () => {
  const cur = Number(localStorage.getItem(REPORT_COUNTER_KEY) || '0') + 1
  localStorage.setItem(REPORT_COUNTER_KEY, String(cur))
  return `${REPORT_BASE_NAME}_${cur}`
}
```

每次点下载，名字递增：

- `HVAC 系统数据分析报告_1.md`
- `HVAC 系统数据分析报告_2.html`
- `HVAC 系统数据分析报告_3.pdf`（实际文件名由用户在「另存为 PDF」对话框确认，浏览器默认填 `<title>`）

刷新页面后计数器仍然延续，不会从 1 重开。如果需要重置，在控制台执行：

```js
localStorage.removeItem('hvac_report_counter')
```

## 六、三种导出对比

| 方式 | 文件类型 | 跨域图 | 是否可编辑 | 用户操作 |
|------|---------|--------|-----------|---------|
| 下载为 MD | .md 源文件 | 原 URL 引用 | 是 | 直接下载 |
| 下载为 HTML | .html 单文件（含打印按钮） | 原 URL 引用 | 是（在编辑器中） | 直接下载 |
| 导出为 PDF | .pdf | 内嵌 | 否（文字可选中） | 弹出打印对话框 → 选「另存为 PDF」→ 保存 |

下载的 HTML 文件**自带一个右上角的「导出为 PDF」按钮**——用户后续随时可以再转 PDF，不依赖平台。

## 七、已知限制

1. **PDF 导出必须弹出打印对话框** —— 浏览器没提供 JS API 静默生成 PDF。完全无对话框只能靠后端 headless 浏览器。
2. **代码高亮的颜色在打印模式下可能丢失** —— 默认浏览器打印不渲染背景色。需要时让用户在打印对话框勾选「背景图形」。
3. **图片超大时仍可能跨页** —— 已用 `max-height: 200mm + page-break-inside: avoid` 缓解，极端情况再调阈值。
4. **文件名递增基于 localStorage** —— 清浏览器数据后会从 1 重新开始；不同浏览器/电脑独立计数。
