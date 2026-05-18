import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Input, Space, Tabs, Tag, Typography, Upload, message } from 'antd';
import { DeleteOutlined, DownloadOutlined, EyeOutlined, FileImageOutlined, FilePdfOutlined, UploadOutlined } from '@ant-design/icons';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import { installWatermark } from './mutation-guard';
import { embedWatermark, extractWatermark } from './lsb';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text, Paragraph } = Typography;
// ─── 子区 A：可见水印 + 防删除 ───────────────────────────────────────────────
function VisibleWatermark() {
    const { user } = useAuthStore();
    const containerRef = useRef(null);
    const [tip, setTip] = useState('');
    const watermarkText = `${user?.display_name || user?.username || 'anonymous'}\n${new Date().toLocaleDateString()}`;
    useEffect(() => {
        if (!containerRef.current)
            return;
        const uninstall = installWatermark(containerRef.current, { text: watermarkText });
        return uninstall;
    }, [watermarkText]);
    const tryDelete = () => {
        const root = containerRef.current;
        if (!root)
            return;
        const wm = root.querySelector('[data-watermark-id]');
        if (wm) {
            wm.remove();
            setTip('已删除水印 DOM 节点 → MutationObserver 会在下一帧自动重建');
            setTimeout(() => setTip(''), 2500);
        }
        else {
            setTip('当前没找到水印节点');
        }
    };
    return (_jsx(Card, { size: "small", title: "\u53EF\u89C1\u6C34\u5370 + \u9632\u5220\u9664\uFF08MutationObserver\uFF09", extra: _jsx(Tag, { color: "purple", children: "DOM \u5B88\u536B" }), children: _jsxs(Space, { direction: "vertical", size: 8, style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u6C34\u5370\u5185\u5BB9\u6765\u81EA\u5F53\u524D\u767B\u5F55\u7528\u6237\u3002\u8BD5\u7740\u7528 Devtools \u5220\u9664\u53F3\u4FA7 [data-watermark-id] \u8282\u70B9\uFF0C\u6216\u70B9\u4E0B\u9762\u6309\u94AE\uFF0C\u770B\u4F1A\u4E0D\u4F1A\u81EA\u52A8\u91CD\u5EFA\u3002" }), _jsxs(Space, { children: [_jsx(Button, { icon: _jsx(DeleteOutlined, {}), onClick: tryDelete, children: "\u8BD5\u7740\u5220\u9664\u6C34\u5370" }), _jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: tip })] }), _jsxs("div", { ref: containerRef, style: {
                        height: 320,
                        border: '1px dashed #d1d5db',
                        background: '#fff',
                        padding: 24,
                        overflow: 'auto',
                    }, children: [_jsx(Paragraph, { children: _jsx(Text, { strong: true, style: { fontSize: 16 }, children: "\uD83D\uDCC4 \u6A21\u62DF\u673A\u5BC6\u6587\u6863" }) }), _jsxs(Paragraph, { children: ["\u8FD9\u4E00\u533A\u57DF\u6F14\u793A\u5E26\u9632\u5220\u6C34\u5370\u7684\u5185\u5BB9\u3002\u6C34\u5370\u662F\u7528 Canvas \u751F\u6210\u7684 PNG\uFF0C\u4F5C\u4E3A\u7EDD\u5BF9\u5B9A\u4F4D div \u7684", _jsx(Text, { code: true, children: "background-image" }), " \u5E73\u94FA\u6E32\u67D3\u3002"] }), _jsxs(Paragraph, { children: ["\u80CC\u540E\u6302\u7740\u4E00\u4E2A ", _jsx(Text, { code: true, children: "MutationObserver" }), "\uFF0C\u76D1\u542C\u6C34\u5370\u5BBF\u4E3B\u548C\u6C34\u5370\u8282\u70B9\u672C\u8EAB\u7684", _jsx(Text, { code: true, children: "childList" }), " / ", _jsx(Text, { code: true, children: "attributes" }), " \u53D8\u5316\u3002\u4E00\u65E6\u8282\u70B9\u88AB\u5220 \u9664/\u9690\u85CF\uFF0C\u7ACB\u523B\u91CD\u5EFA\u3002"] }), _jsx(Paragraph, { type: "secondary", style: { fontSize: 12 }, children: "\u26A0\uFE0F \u8FD9\u53EA\u80FD\u62E6\u5C0F\u767D\u3002\u771F\u6B63\u7684\u9632\u6CC4\u5BC6\u5FC5\u987B\u53E0\u52A0\uFF1A\u76F2\u6C34\u5370 + \u670D\u52A1\u7AEF\u5BA1\u8BA1 + \u4E1A\u52A1\u4FA7\u4E0D\u8BA9\u5BFC\u51FA\u539F\u56FE\u3002" })] })] }) }));
}
// ─── 子区 B：盲水印（LSB） ────────────────────────────────────────────────────
function BlindWatermark() {
    const { user } = useAuthStore();
    const [originalUrl, setOriginalUrl] = useState('');
    const [watermarkedUrl, setWatermarkedUrl] = useState('');
    const [decoded, setDecoded] = useState('');
    const [payload, setPayload] = useState('');
    useEffect(() => {
        if (user)
            setPayload(`uid=${user.id};user=${user.username};t=${Date.now()}`);
    }, [user]);
    const beforeUpload = (file) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const url = e.target?.result;
            setOriginalUrl(url);
            setWatermarkedUrl('');
            setDecoded('');
        };
        reader.readAsDataURL(file);
        return false;
    };
    const doEmbed = async () => {
        if (!originalUrl) {
            message.warning('请先选择图片');
            return;
        }
        try {
            const img = await loadImage(originalUrl);
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
            embedWatermark(data, payload);
            ctx.putImageData(data, 0, 0);
            const out = canvas.toDataURL('image/png'); // 必须 PNG 无损
            setWatermarkedUrl(out);
            message.success('已嵌入盲水印（导出 PNG 才能保留）');
        }
        catch (e) {
            message.error(e.message);
        }
    };
    const doDecode = async (url) => {
        if (!url) {
            message.warning('没有可解码的图片');
            return;
        }
        try {
            const img = await loadImage(url);
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const text = extractWatermark(data);
            setDecoded(text);
            message.success('解码成功');
        }
        catch (e) {
            message.error(e.message);
        }
    };
    const downloadPng = (url, name = 'watermarked.png') => {
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
    };
    return (_jsx(Card, { size: "small", title: "Canvas \u76F2\u6C34\u5370\uFF08LSB \u9690\u5199\uFF09", extra: _jsx(Tag, { color: "cyan", children: "\u8089\u773C\u4E0D\u53EF\u89C1" }), children: _jsxs(Space, { direction: "vertical", size: 12, style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u9009\u4E00\u5F20\u56FE\u7247 \u2192 \u5D4C\u5165\u6C34\u5370 \u2192 \u4E0B\u8F7D PNG \u2192 \u628A PNG \u91CD\u65B0\u4E0A\u4F20\u5230\u300C\u89E3\u7801\u300D\u5904\uFF0C\u80FD\u8FD8\u539F\u51FA\u539F\u5B57\u7B26\u4E32\u3002JPEG \u538B\u7F29\u4F1A\u4E22\u5931\u3002" }), _jsxs(Space, { wrap: true, children: [_jsx(Upload, { accept: "image/*", showUploadList: false, beforeUpload: beforeUpload, children: _jsx(Button, { icon: _jsx(UploadOutlined, {}), children: "\u9009\u62E9\u56FE\u7247" }) }), _jsx(Input, { value: payload, onChange: (e) => setPayload(e.target.value), placeholder: "\u8981\u5D4C\u5165\u7684\u5B57\u7B26\u4E32", style: { width: 320 } }), _jsx(Button, { type: "primary", onClick: doEmbed, disabled: !originalUrl, children: "\u5D4C\u5165\u6C34\u5370" }), watermarkedUrl && (_jsxs(_Fragment, { children: [_jsx(Button, { icon: _jsx(DownloadOutlined, {}), onClick: () => downloadPng(watermarkedUrl), children: "\u4E0B\u8F7D PNG" }), _jsx(Button, { icon: _jsx(EyeOutlined, {}), onClick: () => doDecode(watermarkedUrl), children: "\u89E3\u7801\u672C\u56FE" })] }))] }), _jsxs(Space, { align: "start", size: 16, style: { width: '100%' }, children: [_jsxs("div", { style: { flex: 1 }, children: [_jsx(Text, { strong: true, children: "\u539F\u56FE" }), _jsx("div", { style: { border: '1px dashed #d1d5db', minHeight: 160, marginTop: 6, padding: 8, background: '#fafafa' }, children: originalUrl ? _jsx("img", { src: originalUrl, style: { maxWidth: '100%', maxHeight: 240 } }) : _jsx(Text, { type: "secondary", children: "\u672A\u9009\u62E9" }) })] }), _jsxs("div", { style: { flex: 1 }, children: [_jsx(Text, { strong: true, children: "\u542B\u6C34\u5370\u56FE\uFF08\u8089\u773C\u5E94\u770B\u4E0D\u51FA\u5DEE\u522B\uFF09" }), _jsx("div", { style: { border: '1px dashed #d1d5db', minHeight: 160, marginTop: 6, padding: 8, background: '#fafafa' }, children: watermarkedUrl ? _jsx("img", { src: watermarkedUrl, style: { maxWidth: '100%', maxHeight: 240 } }) : _jsx(Text, { type: "secondary", children: "\u70B9\u300C\u5D4C\u5165\u6C34\u5370\u300D" }) })] })] }), decoded && (_jsx(Alert, { type: "success", message: "\u89E3\u7801\u7ED3\u679C", description: _jsx(Text, { code: true, copyable: true, children: decoded }) })), _jsxs("details", { children: [_jsx("summary", { style: { cursor: 'pointer', color: '#6b7280' }, children: "\uD83D\uDD0E \u89E3\u7801\u4EFB\u610F\u4E0A\u4F20\u7684 PNG\uFF08\u9A8C\u8BC1\u76F2\u6C34\u5370\u8FD8\u5728\uFF09" }), _jsx(Upload, { accept: "image/png", showUploadList: false, beforeUpload: (file) => {
                                const r = new FileReader();
                                r.onload = (e) => doDecode(e.target?.result);
                                r.readAsDataURL(file);
                                return false;
                            }, children: _jsx(Button, { style: { marginTop: 8 }, icon: _jsx(UploadOutlined, {}), children: "\u4E0A\u4F20 PNG \u89E3\u7801" }) })] })] }) }));
}
// ─── 子区 C：导出含水印 PNG / PDF ──────────────────────────────────────────
function ExportWatermark() {
    const { user } = useAuthStore();
    const exportRef = useRef(null);
    const text = `${user?.display_name || user?.username || 'anonymous'} · ${new Date().toLocaleDateString()}`;
    const captureCanvas = async () => {
        if (!exportRef.current)
            throw new Error('未找到导出区域');
        const canvas = await html2canvas(exportRef.current, { background: '#fff', scale: 2 });
        // 叠加水印（不修改 DOM）
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = '#374151';
        ctx.font = `${28 * 2}px sans-serif`;
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((-22 * Math.PI) / 180);
        const tileW = 360 * 2;
        const tileH = 220 * 2;
        const cols = Math.ceil(canvas.width / tileW) + 2;
        const rows = Math.ceil(canvas.height / tileH) + 2;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let r = -rows; r < rows; r++) {
            for (let c = -cols; c < cols; c++) {
                ctx.fillText(text, c * tileW, r * tileH);
            }
        }
        ctx.restore();
        return canvas;
    };
    const exportPng = async () => {
        try {
            const canvas = await captureCanvas();
            const a = document.createElement('a');
            a.href = canvas.toDataURL('image/png');
            a.download = `report-${Date.now()}.png`;
            a.click();
            message.success('已下载 PNG');
        }
        catch (e) {
            message.error(e.message);
        }
    };
    const exportPdf = async () => {
        try {
            const canvas = await captureCanvas();
            const pdf = new jsPDF({
                orientation: canvas.width > canvas.height ? 'l' : 'p',
                unit: 'pt',
                format: [canvas.width, canvas.height],
            });
            pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, canvas.width, canvas.height);
            pdf.save(`report-${Date.now()}.pdf`);
            message.success('已下载 PDF');
        }
        catch (e) {
            message.error(e.message);
        }
    };
    return (_jsx(Card, { size: "small", title: "\u5BFC\u51FA\u542B\u6C34\u5370\uFF08html2canvas + jsPDF\uFF09", extra: _jsx(Tag, { color: "gold", children: "\u62A5\u8868\u573A\u666F" }), children: _jsxs(Space, { direction: "vertical", size: 12, style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u628A\u9875\u9762\u4E0A\u4E00\u5757 DOM \u7528 html2canvas \u622A\u6210 Canvas\uFF0C\u53E0\u52A0\u6C34\u5370\u540E\u5BFC\u51FA\u4E3A PNG / PDF\u3002\u5E38\u89C1\u4E8E\u62A5\u8868\u3001\u8BA2\u5355\u3001\u5408\u540C\u5BFC\u51FA\u3002" }), _jsxs(Space, { children: [_jsx(Button, { type: "primary", icon: _jsx(FileImageOutlined, {}), onClick: exportPng, children: "\u5BFC\u51FA\u542B\u6C34\u5370 PNG" }), _jsx(Button, { icon: _jsx(FilePdfOutlined, {}), onClick: exportPdf, children: "\u5BFC\u51FA\u542B\u6C34\u5370 PDF" })] }), _jsx("div", { ref: exportRef, style: {
                        border: '1px solid #e5e7eb',
                        borderRadius: 8,
                        padding: 24,
                        background: '#fff',
                    }, children: _jsxs(Typography, { children: [_jsx("h2", { style: { marginTop: 0 }, children: "\uD83D\uDCCA 2025 Q1 \u9500\u552E\u5468\u62A5" }), _jsx("p", { children: "\u672C\u5468\u9500\u552E\u989D \u00A51,234,567\uFF0C\u540C\u6BD4\u589E\u957F 23%\u3002Top 3 \u4EA7\u54C1\uFF1AA\u3001B\u3001C\u3002" }), _jsxs("ul", { children: [_jsx("li", { children: "\u534E\u4E1C\u533A\uFF1A\u00A5520,000" }), _jsx("li", { children: "\u534E\u5357\u533A\uFF1A\u00A5410,000" }), _jsx("li", { children: "\u534E\u5317\u533A\uFF1A\u00A5304,567" })] }), _jsxs("p", { style: { color: '#9ca3af', fontSize: 12 }, children: ["\u672C\u62A5\u8868\u81EA\u52A8\u53E0\u52A0 \"", text, "\" \u4F5C\u4E3A\u53EF\u89C1\u6C34\u5370\uFF0C\u6EAF\u6E90\u5230\u64CD\u4F5C\u4EBA\u3002"] })] }) })] }) }));
}
async function loadImage(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
    });
}
function Demo() {
    return (_jsx(Tabs, { defaultActiveKey: "visible", items: [
            { key: 'visible', label: '🛡️ 可见水印 + 防删除', children: _jsx(VisibleWatermark, {}) },
            { key: 'blind', label: '🕵️ Canvas 盲水印 (LSB)', children: _jsx(BlindWatermark, {}) },
            { key: 'export', label: '📤 导出含水印 PNG/PDF', children: _jsx(ExportWatermark, {}) },
        ] }));
}
export default function WatermarkPage() {
    return _jsx(SceneShell, { title: "\u524D\u7AEF\u6C34\u5370\uFF08\u4E09\u4EF6\u5957\uFF09", icon: "\uD83D\uDD12", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
