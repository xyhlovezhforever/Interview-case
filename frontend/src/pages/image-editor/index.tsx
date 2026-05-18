import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Divider, Input, Radio, Slider, Space, Tag, Tooltip, Typography, Upload, message } from 'antd';
import {
  ArrowRightOutlined,
  BgColorsOutlined,
  DownloadOutlined,
  EditOutlined,
  FontSizeOutlined,
  HighlightOutlined,
  PictureOutlined,
  RedoOutlined,
  ReloadOutlined,
  RotateLeftOutlined,
  RotateRightOutlined,
  ScissorOutlined,
  UndoOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { HistoryStack } from './history';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

type Tool = 'none' | 'pencil' | 'arrow' | 'text';
type Filter = 'none' | 'grayscale' | 'invert' | 'sepia';

const MAX_CANVAS_W = 900;
const MAX_CANVAS_H = 560;

function Demo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null); // 标注层（指针绘制时用）
  const historyRef = useRef(new HistoryStack(30));
  const [hasImage, setHasImage] = useState(false);
  const [tool, setTool] = useState<Tool>('none');
  const [color, setColor] = useState('#ef4444');
  const [stroke, setStroke] = useState(4);
  const [brightness, setBrightness] = useState(0); // -100~100
  const [contrast, setContrast] = useState(0);     // -100~100
  const [filter, setFilter] = useState<Filter>('none');
  const [textInput, setTextInput] = useState('标注文字');
  const [, force] = useState(0);

  // 当前画布快照在挂载/上传时初始化
  const refreshUndoButtons = () => force((x) => x + 1);

  const getCtx = () => canvasRef.current!.getContext('2d', { willReadFrequently: true })!;
  const getOverlayCtx = () => overlayRef.current!.getContext('2d')!;

  // 上传图片
  const onUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = canvasRef.current!;
        const overlay = overlayRef.current!;
        // 等比例缩放到容器
        const scale = Math.min(MAX_CANVAS_W / img.naturalWidth, MAX_CANVAS_H / img.naturalHeight, 1);
        const w = Math.round(img.naturalWidth * scale);
        const h = Math.round(img.naturalHeight * scale);
        canvas.width = w; canvas.height = h;
        overlay.width = w; overlay.height = h;
        const ctx = getCtx();
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        setHasImage(true);
        historyRef.current.reset(ctx.getImageData(0, 0, w, h));
        // 重置参数
        setBrightness(0); setContrast(0); setFilter('none');
        refreshUndoButtons();
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
    return false;
  };

  // 把当前画布存为历史
  const snapshot = () => {
    if (!hasImage) return;
    const ctx = getCtx();
    historyRef.current.push(ctx.getImageData(0, 0, canvasRef.current!.width, canvasRef.current!.height));
    refreshUndoButtons();
  };

  // 应用一个 ImageData 到画布
  const restore = (data: ImageData) => {
    const canvas = canvasRef.current!;
    canvas.width = data.width; canvas.height = data.height;
    const overlay = overlayRef.current!;
    overlay.width = data.width; overlay.height = data.height;
    getCtx().putImageData(data, 0, 0);
    refreshUndoButtons();
  };

  const undo = () => {
    const d = historyRef.current.undo();
    if (d) restore(d);
  };
  const redo = () => {
    const d = historyRef.current.redo();
    if (d) restore(d);
  };

  // 旋转 90° 倍数
  const rotate = (deg: 90 | -90 | 180) => {
    if (!hasImage) return;
    const src = canvasRef.current!;
    const ctx = getCtx();
    const data = ctx.getImageData(0, 0, src.width, src.height);
    // 用离屏 canvas 转
    const tmp = document.createElement('canvas');
    tmp.width = src.width; tmp.height = src.height;
    tmp.getContext('2d')!.putImageData(data, 0, 0);

    const swap = deg === 90 || deg === -90;
    const newW = swap ? src.height : src.width;
    const newH = swap ? src.width : src.height;
    src.width = newW; src.height = newH;
    overlayRef.current!.width = newW; overlayRef.current!.height = newH;
    const ctx2 = getCtx();
    ctx2.save();
    ctx2.translate(newW / 2, newH / 2);
    ctx2.rotate((deg * Math.PI) / 180);
    ctx2.drawImage(tmp, -tmp.width / 2, -tmp.height / 2);
    ctx2.restore();
    snapshot();
  };

  // 按比例裁剪居中
  const cropCenter = (ratio: number) => {
    if (!hasImage) return;
    const src = canvasRef.current!;
    const currentRatio = src.width / src.height;
    let cropW = src.width, cropH = src.height;
    if (currentRatio > ratio) {
      cropW = Math.round(src.height * ratio);
    } else {
      cropH = Math.round(src.width / ratio);
    }
    const x = (src.width - cropW) >> 1;
    const y = (src.height - cropH) >> 1;
    const data = getCtx().getImageData(x, y, cropW, cropH);
    src.width = cropW; src.height = cropH;
    overlayRef.current!.width = cropW; overlayRef.current!.height = cropH;
    getCtx().putImageData(data, 0, 0);
    snapshot();
  };

  // 像素级亮度/对比度。亮度 [-100,100]：直接 ±；对比度：以 128 为中心拉伸
  const applyBrightnessContrast = () => {
    if (!hasImage) return;
    // 重要：基于「上一次提交快照」的副本来调，避免反复叠加
    const baseline = historyRef.current['undoStack'].slice(-1)[0];
    if (!baseline) return;
    const canvas = canvasRef.current!;
    const ctx = getCtx();
    const data = new ImageData(new Uint8ClampedArray(baseline.data), baseline.width, baseline.height);
    const b = brightness;
    const factor = (259 * (contrast + 255)) / (255 * (259 - contrast)); // 经典对比度公式
    for (let i = 0; i < data.data.length; i += 4) {
      // 亮度
      let r = data.data[i] + b;
      let g = data.data[i + 1] + b;
      let bl = data.data[i + 2] + b;
      // 对比度
      r = factor * (r - 128) + 128;
      g = factor * (g - 128) + 128;
      bl = factor * (bl - 128) + 128;
      data.data[i] = r;
      data.data[i + 1] = g;
      data.data[i + 2] = bl;
    }
    canvas.width = data.width; canvas.height = data.height;
    ctx.putImageData(data, 0, 0);
  };

  // brightness/contrast 滑块拖动时实时预览，松开后才入历史
  useEffect(() => {
    if (!hasImage) return;
    applyBrightnessContrast();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brightness, contrast]);

  const commitAdjustments = () => {
    snapshot();
  };

  // 滤镜：基于上次快照应用
  const applyFilter = (f: Filter) => {
    setFilter(f);
    if (!hasImage) return;
    const baseline = historyRef.current['undoStack'].slice(-1)[0];
    if (!baseline) return;
    const canvas = canvasRef.current!;
    const ctx = getCtx();
    const data = new ImageData(new Uint8ClampedArray(baseline.data), baseline.width, baseline.height);
    if (f !== 'none') {
      for (let i = 0; i < data.data.length; i += 4) {
        const r = data.data[i], g = data.data[i + 1], b = data.data[i + 2];
        if (f === 'grayscale') {
          const y = 0.299 * r + 0.587 * g + 0.114 * b;
          data.data[i] = data.data[i + 1] = data.data[i + 2] = y;
        } else if (f === 'invert') {
          data.data[i] = 255 - r;
          data.data[i + 1] = 255 - g;
          data.data[i + 2] = 255 - b;
        } else if (f === 'sepia') {
          data.data[i] = Math.min(255, 0.393 * r + 0.769 * g + 0.189 * b);
          data.data[i + 1] = Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b);
          data.data[i + 2] = Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b);
        }
      }
    }
    canvas.width = data.width; canvas.height = data.height;
    ctx.putImageData(data, 0, 0);
    // 立刻入历史（滤镜是离散开关）
    snapshot();
  };

  // 标注：鼠标按下/移动/抬起 → 画到底层 canvas（直接合成，不维护图层）
  const drawingRef = useRef<{ active: boolean; startX: number; startY: number; lastX: number; lastY: number }>({
    active: false, startX: 0, startY: 0, lastX: 0, lastY: 0,
  });

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = overlayRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage || tool === 'none') return;
    overlayRef.current!.setPointerCapture(e.pointerId);
    const { x, y } = getPos(e);
    drawingRef.current = { active: true, startX: x, startY: y, lastX: x, lastY: y };

    if (tool === 'text') {
      const ctx = getCtx();
      ctx.fillStyle = color;
      ctx.font = `${stroke * 6}px sans-serif`;
      ctx.fillText(textInput || '文字', x, y);
      drawingRef.current.active = false;
      snapshot();
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current.active) return;
    const { x, y } = getPos(e);
    if (tool === 'pencil') {
      const ctx = getCtx();
      ctx.strokeStyle = color;
      ctx.lineWidth = stroke;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(drawingRef.current.lastX, drawingRef.current.lastY);
      ctx.lineTo(x, y);
      ctx.stroke();
      drawingRef.current.lastX = x;
      drawingRef.current.lastY = y;
    } else if (tool === 'arrow') {
      // 箭头实时在 overlay 预览，松开时合成到底层
      const oc = getOverlayCtx();
      oc.clearRect(0, 0, overlayRef.current!.width, overlayRef.current!.height);
      drawArrow(oc, drawingRef.current.startX, drawingRef.current.startY, x, y, color, stroke);
      drawingRef.current.lastX = x;
      drawingRef.current.lastY = y;
    }
  };

  const onPointerUp = () => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    if (tool === 'arrow') {
      const ctx = getCtx();
      drawArrow(ctx, drawingRef.current.startX, drawingRef.current.startY, drawingRef.current.lastX, drawingRef.current.lastY, color, stroke);
      getOverlayCtx().clearRect(0, 0, overlayRef.current!.width, overlayRef.current!.height);
    }
    snapshot();
  };

  // 导出
  const exportImage = (format: 'png' | 'jpeg' | 'watermark') => {
    if (!hasImage) {
      message.warning('请先上传图片');
      return;
    }
    const src = canvasRef.current!;
    if (format === 'watermark') {
      // 叠加水印（联动 /watermark 场景思路）
      const tmp = document.createElement('canvas');
      tmp.width = src.width; tmp.height = src.height;
      const ctx = tmp.getContext('2d')!;
      ctx.drawImage(src, 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#1f2937';
      ctx.font = '20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.translate(tmp.width / 2, tmp.height / 2);
      ctx.rotate((-22 * Math.PI) / 180);
      const tileW = 280, tileH = 160;
      for (let r = -tmp.height; r < tmp.height; r += tileH) {
        for (let c = -tmp.width; c < tmp.width; c += tileW) {
          ctx.fillText(`© ${new Date().toLocaleDateString()}`, c, r);
        }
      }
      ctx.restore();
      const a = document.createElement('a');
      a.href = tmp.toDataURL('image/png');
      a.download = `edited-wm-${Date.now()}.png`;
      a.click();
      message.success('已导出带水印 PNG');
      return;
    }
    const a = document.createElement('a');
    a.href = src.toDataURL(`image/${format}`, format === 'jpeg' ? 0.92 : undefined);
    a.download = `edited-${Date.now()}.${format}`;
    a.click();
    message.success(`已导出 ${format.toUpperCase()}`);
  };

  // 键盘快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!hasImage) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault(); undo();
      } else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault(); redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasImage]);

  const canvasCursor = tool === 'pencil' || tool === 'arrow' ? 'crosshair' : tool === 'text' ? 'text' : 'default';

  return (
    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
      {/* 左侧工具栏 */}
      <Card size="small" title="🛠 工具" style={{ width: 220 }}>
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <Upload accept="image/*" showUploadList={false} beforeUpload={onUpload}>
            <Button block icon={<UploadOutlined />} type="primary">上传图片</Button>
          </Upload>

          <Divider style={{ margin: '4px 0' }} plain><Text type="secondary" style={{ fontSize: 11 }}>变换</Text></Divider>
          <Space wrap>
            <Tooltip title="逆时针 90°"><Button icon={<RotateLeftOutlined />} onClick={() => rotate(-90)} disabled={!hasImage} /></Tooltip>
            <Tooltip title="顺时针 90°"><Button icon={<RotateRightOutlined />} onClick={() => rotate(90)} disabled={!hasImage} /></Tooltip>
            <Tooltip title="180°"><Button onClick={() => rotate(180)} disabled={!hasImage}>180°</Button></Tooltip>
          </Space>
          <Space wrap>
            <Tooltip title="居中裁 1:1"><Button icon={<ScissorOutlined />} onClick={() => cropCenter(1)} disabled={!hasImage}>1:1</Button></Tooltip>
            <Tooltip title="居中裁 16:9"><Button onClick={() => cropCenter(16 / 9)} disabled={!hasImage}>16:9</Button></Tooltip>
            <Tooltip title="居中裁 4:3"><Button onClick={() => cropCenter(4 / 3)} disabled={!hasImage}>4:3</Button></Tooltip>
          </Space>

          <Divider style={{ margin: '4px 0' }} plain><Text type="secondary" style={{ fontSize: 11 }}>标注</Text></Divider>
          <Radio.Group value={tool} onChange={(e) => setTool(e.target.value)} optionType="button" buttonStyle="solid" size="small" style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            <Radio.Button value="none">选择</Radio.Button>
            <Radio.Button value="pencil"><EditOutlined /> 画笔</Radio.Button>
            <Radio.Button value="arrow"><ArrowRightOutlined /> 箭头</Radio.Button>
            <Radio.Button value="text"><FontSizeOutlined /> 文字</Radio.Button>
          </Radio.Group>
          <Space style={{ width: '100%' }}>
            <BgColorsOutlined />
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 36, height: 26, padding: 0, border: 'none' }} />
            <Slider min={1} max={20} value={stroke} onChange={(v) => setStroke(v as number)} style={{ flex: 1 }} />
          </Space>
          {tool === 'text' && (
            <Input size="small" prefix={<FontSizeOutlined />} value={textInput} onChange={(e) => setTextInput(e.target.value)} placeholder="点击位置写字" />
          )}

          <Divider style={{ margin: '4px 0' }} plain><Text type="secondary" style={{ fontSize: 11 }}>历史</Text></Divider>
          <Space wrap>
            <Tooltip title="Ctrl+Z"><Button icon={<UndoOutlined />} onClick={undo} disabled={!historyRef.current.canUndo()}>撤销</Button></Tooltip>
            <Tooltip title="Ctrl+Y"><Button icon={<RedoOutlined />} onClick={redo} disabled={!historyRef.current.canRedo()}>重做</Button></Tooltip>
          </Space>
        </Space>
      </Card>

      {/* 中间画布 */}
      <Card
        size="small"
        title={<Space><PictureOutlined /> 画布 {hasImage && <Tag color="blue">{canvasRef.current?.width}×{canvasRef.current?.height}</Tag>}</Space>}
        extra={
          <Space>
            <Button icon={<DownloadOutlined />} onClick={() => exportImage('png')} disabled={!hasImage}>导出 PNG</Button>
            <Button onClick={() => exportImage('jpeg')} disabled={!hasImage}>导出 JPEG</Button>
            <Tooltip title="导出时叠加文字水印（联动 /watermark 场景）">
              <Button onClick={() => exportImage('watermark')} disabled={!hasImage}>含水印导出</Button>
            </Tooltip>
          </Space>
        }
        style={{ flex: 1, minWidth: 540 }}
      >
        {!hasImage && (
          <Alert
            type="info"
            showIcon
            message="点左侧「上传图片」开始编辑。所有操作都基于像素 ImageData，撤销栈最多 30 张快照。"
            style={{ marginBottom: 12 }}
          />
        )}
        <div
          style={{
            position: 'relative',
            display: 'inline-block',
            border: '1px dashed #d1d5db',
            background:
              'repeating-conic-gradient(#f5f5f5 0% 25%, #fff 0% 50%) 0 0 / 20px 20px',
            cursor: canvasCursor,
          }}
        >
          <canvas ref={canvasRef} width={500} height={300} style={{ display: 'block' }} />
          <canvas
            ref={overlayRef}
            width={500}
            height={300}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            style={{ position: 'absolute', inset: 0, cursor: canvasCursor }}
          />
        </div>
      </Card>

      {/* 右侧滤镜/调色 */}
      <Card size="small" title={<Space><HighlightOutlined /> 滤镜 / 调色</Space>} style={{ width: 240 }}>
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          <div>
            <Text type="secondary" style={{ fontSize: 11 }}>亮度 ({brightness})</Text>
            <Slider min={-100} max={100} value={brightness} onChange={(v) => setBrightness(v as number)} onChangeComplete={commitAdjustments} disabled={!hasImage} />
          </div>
          <div>
            <Text type="secondary" style={{ fontSize: 11 }}>对比度 ({contrast})</Text>
            <Slider min={-100} max={100} value={contrast} onChange={(v) => setContrast(v as number)} onChangeComplete={commitAdjustments} disabled={!hasImage} />
          </div>
          <Divider style={{ margin: '4px 0' }} plain><Text type="secondary" style={{ fontSize: 11 }}>滤镜</Text></Divider>
          <Radio.Group value={filter} onChange={(e) => applyFilter(e.target.value)} disabled={!hasImage}>
            <Space direction="vertical">
              <Radio value="none">原图</Radio>
              <Radio value="grayscale">灰度</Radio>
              <Radio value="sepia">复古</Radio>
              <Radio value="invert">反色</Radio>
            </Space>
          </Radio.Group>
          <Divider style={{ margin: '4px 0' }} plain />
          <Button
            block
            icon={<ReloadOutlined />}
            disabled={!hasImage}
            onClick={() => {
              setBrightness(0); setContrast(0); applyFilter('none');
            }}
          >
            重置滤镜
          </Button>
        </Space>
      </Card>
    </div>
  );
}

function drawArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, stroke: number) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, stroke * 3);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = stroke;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function ImageEditorPage() {
  return <SceneShell title="Canvas 图片编辑器" icon="🎨" demo={<Demo />} doc={doc} steps={steps} />;
}
