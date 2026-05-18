import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Divider, Input, Radio, Slider, Space, Tag, Tooltip, Typography, Upload, message } from 'antd';
import { ArrowRightOutlined, BgColorsOutlined, DownloadOutlined, EditOutlined, FontSizeOutlined, HighlightOutlined, PictureOutlined, RedoOutlined, ReloadOutlined, RotateLeftOutlined, RotateRightOutlined, ScissorOutlined, UndoOutlined, UploadOutlined, } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { HistoryStack } from './history';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
const MAX_CANVAS_W = 900;
const MAX_CANVAS_H = 560;
function Demo() {
    const canvasRef = useRef(null);
    const overlayRef = useRef(null); // 标注层（指针绘制时用）
    const historyRef = useRef(new HistoryStack(30));
    const [hasImage, setHasImage] = useState(false);
    const [tool, setTool] = useState('none');
    const [color, setColor] = useState('#ef4444');
    const [stroke, setStroke] = useState(4);
    const [brightness, setBrightness] = useState(0); // -100~100
    const [contrast, setContrast] = useState(0); // -100~100
    const [filter, setFilter] = useState('none');
    const [textInput, setTextInput] = useState('标注文字');
    const [, force] = useState(0);
    // 当前画布快照在挂载/上传时初始化
    const refreshUndoButtons = () => force((x) => x + 1);
    const getCtx = () => canvasRef.current.getContext('2d', { willReadFrequently: true });
    const getOverlayCtx = () => overlayRef.current.getContext('2d');
    // 上传图片
    const onUpload = (file) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = canvasRef.current;
                const overlay = overlayRef.current;
                // 等比例缩放到容器
                const scale = Math.min(MAX_CANVAS_W / img.naturalWidth, MAX_CANVAS_H / img.naturalHeight, 1);
                const w = Math.round(img.naturalWidth * scale);
                const h = Math.round(img.naturalHeight * scale);
                canvas.width = w;
                canvas.height = h;
                overlay.width = w;
                overlay.height = h;
                const ctx = getCtx();
                ctx.clearRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                setHasImage(true);
                historyRef.current.reset(ctx.getImageData(0, 0, w, h));
                // 重置参数
                setBrightness(0);
                setContrast(0);
                setFilter('none');
                refreshUndoButtons();
            };
            img.src = e.target?.result;
        };
        reader.readAsDataURL(file);
        return false;
    };
    // 把当前画布存为历史
    const snapshot = () => {
        if (!hasImage)
            return;
        const ctx = getCtx();
        historyRef.current.push(ctx.getImageData(0, 0, canvasRef.current.width, canvasRef.current.height));
        refreshUndoButtons();
    };
    // 应用一个 ImageData 到画布
    const restore = (data) => {
        const canvas = canvasRef.current;
        canvas.width = data.width;
        canvas.height = data.height;
        const overlay = overlayRef.current;
        overlay.width = data.width;
        overlay.height = data.height;
        getCtx().putImageData(data, 0, 0);
        refreshUndoButtons();
    };
    const undo = () => {
        const d = historyRef.current.undo();
        if (d)
            restore(d);
    };
    const redo = () => {
        const d = historyRef.current.redo();
        if (d)
            restore(d);
    };
    // 旋转 90° 倍数
    const rotate = (deg) => {
        if (!hasImage)
            return;
        const src = canvasRef.current;
        const ctx = getCtx();
        const data = ctx.getImageData(0, 0, src.width, src.height);
        // 用离屏 canvas 转
        const tmp = document.createElement('canvas');
        tmp.width = src.width;
        tmp.height = src.height;
        tmp.getContext('2d').putImageData(data, 0, 0);
        const swap = deg === 90 || deg === -90;
        const newW = swap ? src.height : src.width;
        const newH = swap ? src.width : src.height;
        src.width = newW;
        src.height = newH;
        overlayRef.current.width = newW;
        overlayRef.current.height = newH;
        const ctx2 = getCtx();
        ctx2.save();
        ctx2.translate(newW / 2, newH / 2);
        ctx2.rotate((deg * Math.PI) / 180);
        ctx2.drawImage(tmp, -tmp.width / 2, -tmp.height / 2);
        ctx2.restore();
        snapshot();
    };
    // 按比例裁剪居中
    const cropCenter = (ratio) => {
        if (!hasImage)
            return;
        const src = canvasRef.current;
        const currentRatio = src.width / src.height;
        let cropW = src.width, cropH = src.height;
        if (currentRatio > ratio) {
            cropW = Math.round(src.height * ratio);
        }
        else {
            cropH = Math.round(src.width / ratio);
        }
        const x = (src.width - cropW) >> 1;
        const y = (src.height - cropH) >> 1;
        const data = getCtx().getImageData(x, y, cropW, cropH);
        src.width = cropW;
        src.height = cropH;
        overlayRef.current.width = cropW;
        overlayRef.current.height = cropH;
        getCtx().putImageData(data, 0, 0);
        snapshot();
    };
    // 像素级亮度/对比度。亮度 [-100,100]：直接 ±；对比度：以 128 为中心拉伸
    const applyBrightnessContrast = () => {
        if (!hasImage)
            return;
        // 重要：基于「上一次提交快照」的副本来调，避免反复叠加
        const baseline = historyRef.current['undoStack'].slice(-1)[0];
        if (!baseline)
            return;
        const canvas = canvasRef.current;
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
        canvas.width = data.width;
        canvas.height = data.height;
        ctx.putImageData(data, 0, 0);
    };
    // brightness/contrast 滑块拖动时实时预览，松开后才入历史
    useEffect(() => {
        if (!hasImage)
            return;
        applyBrightnessContrast();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [brightness, contrast]);
    const commitAdjustments = () => {
        snapshot();
    };
    // 滤镜：基于上次快照应用
    const applyFilter = (f) => {
        setFilter(f);
        if (!hasImage)
            return;
        const baseline = historyRef.current['undoStack'].slice(-1)[0];
        if (!baseline)
            return;
        const canvas = canvasRef.current;
        const ctx = getCtx();
        const data = new ImageData(new Uint8ClampedArray(baseline.data), baseline.width, baseline.height);
        if (f !== 'none') {
            for (let i = 0; i < data.data.length; i += 4) {
                const r = data.data[i], g = data.data[i + 1], b = data.data[i + 2];
                if (f === 'grayscale') {
                    const y = 0.299 * r + 0.587 * g + 0.114 * b;
                    data.data[i] = data.data[i + 1] = data.data[i + 2] = y;
                }
                else if (f === 'invert') {
                    data.data[i] = 255 - r;
                    data.data[i + 1] = 255 - g;
                    data.data[i + 2] = 255 - b;
                }
                else if (f === 'sepia') {
                    data.data[i] = Math.min(255, 0.393 * r + 0.769 * g + 0.189 * b);
                    data.data[i + 1] = Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b);
                    data.data[i + 2] = Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b);
                }
            }
        }
        canvas.width = data.width;
        canvas.height = data.height;
        ctx.putImageData(data, 0, 0);
        // 立刻入历史（滤镜是离散开关）
        snapshot();
    };
    // 标注：鼠标按下/移动/抬起 → 画到底层 canvas（直接合成，不维护图层）
    const drawingRef = useRef({
        active: false, startX: 0, startY: 0, lastX: 0, lastY: 0,
    });
    const getPos = (e) => {
        const rect = overlayRef.current.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onPointerDown = (e) => {
        if (!hasImage || tool === 'none')
            return;
        overlayRef.current.setPointerCapture(e.pointerId);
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
    const onPointerMove = (e) => {
        if (!drawingRef.current.active)
            return;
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
        }
        else if (tool === 'arrow') {
            // 箭头实时在 overlay 预览，松开时合成到底层
            const oc = getOverlayCtx();
            oc.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
            drawArrow(oc, drawingRef.current.startX, drawingRef.current.startY, x, y, color, stroke);
            drawingRef.current.lastX = x;
            drawingRef.current.lastY = y;
        }
    };
    const onPointerUp = () => {
        if (!drawingRef.current.active)
            return;
        drawingRef.current.active = false;
        if (tool === 'arrow') {
            const ctx = getCtx();
            drawArrow(ctx, drawingRef.current.startX, drawingRef.current.startY, drawingRef.current.lastX, drawingRef.current.lastY, color, stroke);
            getOverlayCtx().clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
        }
        snapshot();
    };
    // 导出
    const exportImage = (format) => {
        if (!hasImage) {
            message.warning('请先上传图片');
            return;
        }
        const src = canvasRef.current;
        if (format === 'watermark') {
            // 叠加水印（联动 /watermark 场景思路）
            const tmp = document.createElement('canvas');
            tmp.width = src.width;
            tmp.height = src.height;
            const ctx = tmp.getContext('2d');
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
        const onKey = (e) => {
            if (!hasImage)
                return;
            const ctrl = e.ctrlKey || e.metaKey;
            if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
                e.preventDefault();
                undo();
            }
            else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
                e.preventDefault();
                redo();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasImage]);
    const canvasCursor = tool === 'pencil' || tool === 'arrow' ? 'crosshair' : tool === 'text' ? 'text' : 'default';
    return (_jsxs("div", { style: { display: 'flex', gap: 16, flexWrap: 'wrap' }, children: [_jsx(Card, { size: "small", title: "\uD83D\uDEE0 \u5DE5\u5177", style: { width: 220 }, children: _jsxs(Space, { direction: "vertical", size: 10, style: { width: '100%' }, children: [_jsx(Upload, { accept: "image/*", showUploadList: false, beforeUpload: onUpload, children: _jsx(Button, { block: true, icon: _jsx(UploadOutlined, {}), type: "primary", children: "\u4E0A\u4F20\u56FE\u7247" }) }), _jsx(Divider, { style: { margin: '4px 0' }, plain: true, children: _jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: "\u53D8\u6362" }) }), _jsxs(Space, { wrap: true, children: [_jsx(Tooltip, { title: "\u9006\u65F6\u9488 90\u00B0", children: _jsx(Button, { icon: _jsx(RotateLeftOutlined, {}), onClick: () => rotate(-90), disabled: !hasImage }) }), _jsx(Tooltip, { title: "\u987A\u65F6\u9488 90\u00B0", children: _jsx(Button, { icon: _jsx(RotateRightOutlined, {}), onClick: () => rotate(90), disabled: !hasImage }) }), _jsx(Tooltip, { title: "180\u00B0", children: _jsx(Button, { onClick: () => rotate(180), disabled: !hasImage, children: "180\u00B0" }) })] }), _jsxs(Space, { wrap: true, children: [_jsx(Tooltip, { title: "\u5C45\u4E2D\u88C1 1:1", children: _jsx(Button, { icon: _jsx(ScissorOutlined, {}), onClick: () => cropCenter(1), disabled: !hasImage, children: "1:1" }) }), _jsx(Tooltip, { title: "\u5C45\u4E2D\u88C1 16:9", children: _jsx(Button, { onClick: () => cropCenter(16 / 9), disabled: !hasImage, children: "16:9" }) }), _jsx(Tooltip, { title: "\u5C45\u4E2D\u88C1 4:3", children: _jsx(Button, { onClick: () => cropCenter(4 / 3), disabled: !hasImage, children: "4:3" }) })] }), _jsx(Divider, { style: { margin: '4px 0' }, plain: true, children: _jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: "\u6807\u6CE8" }) }), _jsxs(Radio.Group, { value: tool, onChange: (e) => setTool(e.target.value), optionType: "button", buttonStyle: "solid", size: "small", style: { display: 'flex', flexWrap: 'wrap', gap: 4 }, children: [_jsx(Radio.Button, { value: "none", children: "\u9009\u62E9" }), _jsxs(Radio.Button, { value: "pencil", children: [_jsx(EditOutlined, {}), " \u753B\u7B14"] }), _jsxs(Radio.Button, { value: "arrow", children: [_jsx(ArrowRightOutlined, {}), " \u7BAD\u5934"] }), _jsxs(Radio.Button, { value: "text", children: [_jsx(FontSizeOutlined, {}), " \u6587\u5B57"] })] }), _jsxs(Space, { style: { width: '100%' }, children: [_jsx(BgColorsOutlined, {}), _jsx("input", { type: "color", value: color, onChange: (e) => setColor(e.target.value), style: { width: 36, height: 26, padding: 0, border: 'none' } }), _jsx(Slider, { min: 1, max: 20, value: stroke, onChange: (v) => setStroke(v), style: { flex: 1 } })] }), tool === 'text' && (_jsx(Input, { size: "small", prefix: _jsx(FontSizeOutlined, {}), value: textInput, onChange: (e) => setTextInput(e.target.value), placeholder: "\u70B9\u51FB\u4F4D\u7F6E\u5199\u5B57" })), _jsx(Divider, { style: { margin: '4px 0' }, plain: true, children: _jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: "\u5386\u53F2" }) }), _jsxs(Space, { wrap: true, children: [_jsx(Tooltip, { title: "Ctrl+Z", children: _jsx(Button, { icon: _jsx(UndoOutlined, {}), onClick: undo, disabled: !historyRef.current.canUndo(), children: "\u64A4\u9500" }) }), _jsx(Tooltip, { title: "Ctrl+Y", children: _jsx(Button, { icon: _jsx(RedoOutlined, {}), onClick: redo, disabled: !historyRef.current.canRedo(), children: "\u91CD\u505A" }) })] })] }) }), _jsxs(Card, { size: "small", title: _jsxs(Space, { children: [_jsx(PictureOutlined, {}), " \u753B\u5E03 ", hasImage && _jsxs(Tag, { color: "blue", children: [canvasRef.current?.width, "\u00D7", canvasRef.current?.height] })] }), extra: _jsxs(Space, { children: [_jsx(Button, { icon: _jsx(DownloadOutlined, {}), onClick: () => exportImage('png'), disabled: !hasImage, children: "\u5BFC\u51FA PNG" }), _jsx(Button, { onClick: () => exportImage('jpeg'), disabled: !hasImage, children: "\u5BFC\u51FA JPEG" }), _jsx(Tooltip, { title: "\u5BFC\u51FA\u65F6\u53E0\u52A0\u6587\u5B57\u6C34\u5370\uFF08\u8054\u52A8 /watermark \u573A\u666F\uFF09", children: _jsx(Button, { onClick: () => exportImage('watermark'), disabled: !hasImage, children: "\u542B\u6C34\u5370\u5BFC\u51FA" }) })] }), style: { flex: 1, minWidth: 540 }, children: [!hasImage && (_jsx(Alert, { type: "info", showIcon: true, message: "\u70B9\u5DE6\u4FA7\u300C\u4E0A\u4F20\u56FE\u7247\u300D\u5F00\u59CB\u7F16\u8F91\u3002\u6240\u6709\u64CD\u4F5C\u90FD\u57FA\u4E8E\u50CF\u7D20 ImageData\uFF0C\u64A4\u9500\u6808\u6700\u591A 30 \u5F20\u5FEB\u7167\u3002", style: { marginBottom: 12 } })), _jsxs("div", { style: {
                            position: 'relative',
                            display: 'inline-block',
                            border: '1px dashed #d1d5db',
                            background: 'repeating-conic-gradient(#f5f5f5 0% 25%, #fff 0% 50%) 0 0 / 20px 20px',
                            cursor: canvasCursor,
                        }, children: [_jsx("canvas", { ref: canvasRef, width: 500, height: 300, style: { display: 'block' } }), _jsx("canvas", { ref: overlayRef, width: 500, height: 300, onPointerDown: onPointerDown, onPointerMove: onPointerMove, onPointerUp: onPointerUp, style: { position: 'absolute', inset: 0, cursor: canvasCursor } })] })] }), _jsx(Card, { size: "small", title: _jsxs(Space, { children: [_jsx(HighlightOutlined, {}), " \u6EE4\u955C / \u8C03\u8272"] }), style: { width: 240 }, children: _jsxs(Space, { direction: "vertical", size: 10, style: { width: '100%' }, children: [_jsxs("div", { children: [_jsxs(Text, { type: "secondary", style: { fontSize: 11 }, children: ["\u4EAE\u5EA6 (", brightness, ")"] }), _jsx(Slider, { min: -100, max: 100, value: brightness, onChange: (v) => setBrightness(v), onChangeComplete: commitAdjustments, disabled: !hasImage })] }), _jsxs("div", { children: [_jsxs(Text, { type: "secondary", style: { fontSize: 11 }, children: ["\u5BF9\u6BD4\u5EA6 (", contrast, ")"] }), _jsx(Slider, { min: -100, max: 100, value: contrast, onChange: (v) => setContrast(v), onChangeComplete: commitAdjustments, disabled: !hasImage })] }), _jsx(Divider, { style: { margin: '4px 0' }, plain: true, children: _jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: "\u6EE4\u955C" }) }), _jsx(Radio.Group, { value: filter, onChange: (e) => applyFilter(e.target.value), disabled: !hasImage, children: _jsxs(Space, { direction: "vertical", children: [_jsx(Radio, { value: "none", children: "\u539F\u56FE" }), _jsx(Radio, { value: "grayscale", children: "\u7070\u5EA6" }), _jsx(Radio, { value: "sepia", children: "\u590D\u53E4" }), _jsx(Radio, { value: "invert", children: "\u53CD\u8272" })] }) }), _jsx(Divider, { style: { margin: '4px 0' }, plain: true }), _jsx(Button, { block: true, icon: _jsx(ReloadOutlined, {}), disabled: !hasImage, onClick: () => {
                                setBrightness(0);
                                setContrast(0);
                                applyFilter('none');
                            }, children: "\u91CD\u7F6E\u6EE4\u955C" })] }) })] }));
}
function drawArrow(ctx, x1, y1, x2, y2, color, stroke) {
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
    return _jsx(SceneShell, { title: "Canvas \u56FE\u7247\u7F16\u8F91\u5668", icon: "\uD83C\uDFA8", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
