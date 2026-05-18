/**
 * 防删除水印守卫：
 * 用 MutationObserver 监听水印宿主节点的 childList / attributes 变化。
 * 一旦水印 DOM 被删除/隐藏/属性篡改，立即重建。
 *
 * 局限：
 * - 用户可在 Devtools 把 JS 改了停掉守卫，根本绕过
 * - 用户可以截屏（不依赖 DOM）
 * 所以纯前端"防删除"只能拦小白；真正防泄密要结合盲水印 + 服务端审计。
 */
export interface WatermarkOptions {
  text: string;
  width?: number;
  height?: number;
  angle?: number;
  color?: string;
  fontSize?: number;
}

function renderTile(opts: Required<WatermarkOptions>): string {
  const canvas = document.createElement('canvas');
  canvas.width = opts.width;
  canvas.height = opts.height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, opts.width, opts.height);
  ctx.translate(opts.width / 2, opts.height / 2);
  ctx.rotate((opts.angle * Math.PI) / 180);
  ctx.font = `${opts.fontSize}px sans-serif`;
  ctx.fillStyle = opts.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 多行
  const lines = opts.text.split('\n');
  const lineHeight = opts.fontSize * 1.4;
  const totalH = lineHeight * lines.length;
  lines.forEach((line, i) => {
    ctx.fillText(line, 0, i * lineHeight - totalH / 2 + lineHeight / 2);
  });
  return canvas.toDataURL('image/png');
}

const WATERMARK_ATTR = 'data-watermark-id';

export function installWatermark(container: HTMLElement, partial: WatermarkOptions): () => void {
  const opts: Required<WatermarkOptions> = {
    width: 240,
    height: 160,
    angle: -22,
    color: 'rgba(120, 120, 120, 0.22)',
    fontSize: 16,
    ...partial,
  };
  const id = `wm-${Math.random().toString(36).slice(2, 10)}`;

  // 确保 container 可作为 relative 锚点
  const prevPosition = container.style.position;
  if (!prevPosition || prevPosition === 'static') {
    container.style.position = 'relative';
  }

  const dataUrl = renderTile(opts);

  const create = () => {
    const node = document.createElement('div');
    node.setAttribute(WATERMARK_ATTR, id);
    node.style.cssText = [
      'position: absolute',
      'inset: 0',
      `background-image: url(${dataUrl})`,
      `background-size: ${opts.width}px ${opts.height}px`,
      'background-repeat: repeat',
      'pointer-events: none',
      'z-index: 9999',
      'user-select: none',
    ].join(';');
    container.appendChild(node);
    return node;
  };

  let node = create();

  const observer = new MutationObserver((mutations) => {
    let needRebuild = false;
    for (const m of mutations) {
      if (m.type === 'childList') {
        for (const removed of m.removedNodes) {
          if (removed instanceof HTMLElement && removed.getAttribute(WATERMARK_ATTR) === id) {
            needRebuild = true;
            break;
          }
        }
      }
      if (m.type === 'attributes' && m.target instanceof HTMLElement && m.target.getAttribute(WATERMARK_ATTR) === id) {
        // 被改了样式（比如 display:none），也重建
        needRebuild = true;
      }
      if (needRebuild) break;
    }
    if (needRebuild) {
      // 重建（先移除可能残留的）
      container.querySelectorAll(`[${WATERMARK_ATTR}="${id}"]`).forEach((n) => n.remove());
      node = create();
    }
  });
  observer.observe(container, { childList: true, subtree: false });
  observer.observe(node, { attributes: true, attributeFilter: ['style', 'class'] });

  return () => {
    observer.disconnect();
    container.querySelectorAll(`[${WATERMARK_ATTR}="${id}"]`).forEach((n) => n.remove());
    if (!prevPosition) container.style.position = '';
  };
}
