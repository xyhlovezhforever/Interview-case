# 骨架屏 + 图片懒加载

## 1. 骨架屏（Skeleton Screen）

骨架屏是内容加载时的灰色占位 UI，让用户感知到"内容在来的路上"，减少等待焦虑。

**骨架屏 vs 加载 Spinner**：

| | Spinner | 骨架屏 |
|---|---|---|
| 用户感受 | "不知道要等多久" | "已经知道大概有什么" |
| 布局稳定性 | 内容加载后布局跳动 | 占位形状和真实内容接近，跳动小 |
| 适用场景 | 操作型等待（提交、保存） | 内容型加载（Feed、列表、详情页） |

## 2. 图片懒加载

**原理**：只有图片进入（或接近）视口时才开始加载，减少初始加载的资源量。

```ts
const observer = new IntersectionObserver(
  ([entry]) => {
    if (entry.isIntersecting) {
      img.src = img.dataset.src!;  // 触发加载
      observer.disconnect();
    }
  },
  { rootMargin: '100px' }  // 提前 100px 触发
);
observer.observe(imgElement);
```

**原生懒加载**（现代浏览器）：

```html
<img src="photo.jpg" loading="lazy" />
```

简单有效，但无法控制预加载距离。

## 3. CLS（累积布局偏移）防治

CLS 是 Core Web Vitals 指标，图片加载后撑开页面导致内容跳动。

**解决方案：宽高比占位**

```css
.img-wrapper {
  /* 已知宽高比为 16:9 */
  padding-bottom: 56.25%;  /* 9/16 = 0.5625 */
  position: relative;
  background: #f3f4f6;  /* 占位色 */
}
.img-wrapper img {
  position: absolute;
  inset: 0;
  width: 100%; height: 100%;
  object-fit: cover;
}
```

后端返回 `aspect_ratio` 字段，前端据此计算 `padding-bottom`，图片加载前后高度一致，CLS = 0。

## 4. 渐显动画

```css
img {
  opacity: 0;
  transition: opacity 0.4s;
}
img.loaded {
  opacity: 1;
}
```

图片加载完成后触发 `onLoad` 事件，添加 `loaded` class，平滑显示。

## 5. 面试追问

**Q: IntersectionObserver 和 scroll 事件哪个好？**  
A: IntersectionObserver 更好：浏览器底层实现，不占主线程；scroll 事件在主线程，高频触发影响性能，需节流。

**Q: 如何处理图片加载失败？**  
A: 监听 `onError` 事件，显示占位图或错误提示：`img.onerror = () => img.src = '/fallback.png'`。

**Q: LCP（最大内容绘制）和懒加载冲突怎么办？**  
A: 首屏关键图片不懒加载（`loading="eager"`），加 `fetchpriority="high"`；只对首屏以下的图片懒加载。
