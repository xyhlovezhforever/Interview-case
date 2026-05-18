import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Divider, Progress, Row, Space, Spin, Tag, Tooltip, Typography, Upload, message, } from 'antd';
import { CheckCircleOutlined, CloudUploadOutlined, InboxOutlined, PauseCircleOutlined, PlayCircleOutlined, ReloadOutlined, ThunderboltOutlined, } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text, Paragraph } = Typography;
const { Dragger } = Upload;
// ─── Constants ───────────────────────────────────────────────────────────────
const CHUNK_SIZE = 50 * 1024; // 50 KB per chunk（演示用，生产通常 5~10 MB）
const MAX_CONCURRENT = 3; // 最大并发分片上传数
// ─── Helpers ──────────────────────────────────────────────────────────────────
/** 使用 SubtleCrypto 计算 ArrayBuffer 的 MD5（返回十六进制字符串）。
 *  注意：SubtleCrypto 原生提供 SHA-256，不提供 MD5。
 *  此处用 SHA-256 前 16 字节模拟 MD5 长度作为演示；生产中应使用 SparkMD5。
 */
async function hashBuffer(buf) {
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    const bytes = new Uint8Array(hashBuf).slice(0, 16); // 取前 16 字节 = 128 bit
    return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}
function formatSize(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
// ─── Chunk grid cell ──────────────────────────────────────────────────────────
const CHUNK_COLORS = {
    pending: '#e5e7eb',
    uploading: '#3b82f6',
    done: '#10b981',
    error: '#ef4444',
};
function ChunkGrid({ chunks }) {
    if (chunks.length === 0)
        return null;
    return (_jsxs("div", { children: [_jsxs(Text, { type: "secondary", style: { fontSize: 12, display: 'block', marginBottom: 6 }, children: ["\u5206\u7247\u72B6\u6001\uFF08\u7070=\u672A\u4F20\uFF0C\u84DD=\u4F20\u4E2D\uFF0C\u7EFF=\u5B8C\u6210\uFF0C\u7EA2=\u5931\u8D25\uFF09\u5171 ", chunks.length, " \u7247"] }), _jsx("div", { style: { display: 'flex', flexWrap: 'wrap', gap: 4 }, children: chunks.map((c) => (_jsx(Tooltip, { title: `分片 #${c.index}  ${formatSize(c.end - c.start)}  ${c.state}`, children: _jsx("div", { style: {
                            width: 16,
                            height: 16,
                            borderRadius: 2,
                            background: CHUNK_COLORS[c.state],
                            cursor: 'default',
                            transition: 'background 0.3s',
                        } }) }, c.index))) })] }));
}
// ─── Main Demo ────────────────────────────────────────────────────────────────
function Demo() {
    const [file, setFile] = useState(null);
    const [fileMd5, setFileMd5] = useState('');
    const [uploadId, setUploadId] = useState('');
    const [chunks, setChunks] = useState([]);
    const [status, setStatus] = useState('idle');
    const [totalProgress, setTotalProgress] = useState(0);
    const [result, setResult] = useState(null);
    const [hashProgress, setHashProgress] = useState(0);
    // 暂停控制
    const pausedRef = useRef(false);
    const abortControllersRef = useRef(new Map());
    // ── 计算进度 ────────────────────────────────────────────────────────────────
    const calcProgress = useCallback((cs) => {
        if (cs.length === 0)
            return 0;
        const done = cs.filter((c) => c.state === 'done').length;
        return Math.round((done / cs.length) * 100);
    }, []);
    // ── 更新单片状态 ─────────────────────────────────────────────────────────────
    const setChunkState = (index, state) => {
        setChunks((prev) => {
            const next = prev.map((c) => (c.index === index ? { ...c, state } : c));
            setTotalProgress(calcProgress(next));
            return next;
        });
    };
    // ── 文件选择 ─────────────────────────────────────────────────────────────────
    const onFileSelect = useCallback(async (f) => {
        setFile(f);
        setStatus('hashing');
        setResult(null);
        setChunks([]);
        setTotalProgress(0);
        setHashProgress(0);
        pausedRef.current = false;
        // 计算整体文件 hash（分批处理大文件，避免一次性读内存）
        const totalChunks = Math.ceil(f.size / CHUNK_SIZE);
        const chunkInfos = [];
        for (let i = 0; i < totalChunks; i++) {
            const start = i * CHUNK_SIZE;
            const end = Math.min(start + CHUNK_SIZE, f.size);
            const buf = await f.slice(start, end).arrayBuffer();
            const md5 = await hashBuffer(buf);
            chunkInfos.push({ index: i, start, end, md5, state: 'pending' });
            setHashProgress(Math.round(((i + 1) / totalChunks) * 100));
        }
        // 计算整体文件 hash
        const wholeBuffer = await f.arrayBuffer();
        const fMd5 = await hashBuffer(wholeBuffer);
        setFileMd5(fMd5);
        setChunks(chunkInfos);
        setStatus('idle');
        message.success(`文件解析完成，共 ${totalChunks} 个分片`);
    }, [calcProgress]);
    // ── Init 上传 ─────────────────────────────────────────────────────────────
    const initUpload = async (f, fMd5, cs) => {
        setStatus('initing');
        try {
            const { data } = await client.post('/upload/init', {
                filename: f.name,
                file_md5: fMd5,
                file_size: f.size,
                total_chunks: cs.length,
                chunk_size: CHUNK_SIZE,
            });
            // 秒传：后端已有该文件，直接返回完成
            if (data.instant) {
                setStatus('instant');
                setTotalProgress(100);
                setChunks((prev) => prev.map((c) => ({ ...c, state: 'done' })));
                setResult(data);
                message.success('秒传成功！服务端已有相同文件');
                return null;
            }
            setUploadId(data.upload_id);
            return data.upload_id;
        }
        catch (err) {
            message.error(err?.response?.data?.detail ?? '初始化失败');
            setStatus('idle');
            return null;
        }
    };
    // ── 上传单片 ─────────────────────────────────────────────────────────────
    const uploadChunk = async (f, uid, chunk) => {
        const ac = new AbortController();
        abortControllersRef.current.set(chunk.index, ac);
        const formData = new FormData();
        formData.append('upload_id', uid);
        formData.append('chunk_index', String(chunk.index));
        formData.append('chunk_md5', chunk.md5);
        formData.append('chunk', f.slice(chunk.start, chunk.end), `chunk_${chunk.index}`);
        setChunkState(chunk.index, 'uploading');
        try {
            await client.post('/upload/chunk', formData, {
                signal: ac.signal,
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setChunkState(chunk.index, 'done');
            return true;
        }
        catch (err) {
            if (err?.name === 'CanceledError' || err?.name === 'AbortError') {
                setChunkState(chunk.index, 'pending'); // 暂停后恢复为 pending
                return false;
            }
            setChunkState(chunk.index, 'error');
            return false;
        }
        finally {
            abortControllersRef.current.delete(chunk.index);
        }
    };
    // ── 并发上传控制池 ───────────────────────────────────────────────────────────
    const uploadAllChunks = async (f, uid, cs) => {
        const pending = cs.filter((c) => c.state === 'pending' || c.state === 'error');
        let idx = 0;
        let failCount = 0;
        const worker = async () => {
            while (idx < pending.length) {
                if (pausedRef.current)
                    break;
                const chunk = pending[idx++];
                const ok = await uploadChunk(f, uid, chunk);
                if (!ok && !pausedRef.current)
                    failCount++;
            }
        };
        // 启动 MAX_CONCURRENT 个并发 worker
        await Promise.all(Array.from({ length: MAX_CONCURRENT }, worker));
        return failCount;
    };
    // ── 开始/继续上传 ──────────────────────────────────────────────────────────
    const startUpload = async () => {
        if (!file || chunks.length === 0)
            return;
        pausedRef.current = false;
        // 如果还没 init 过（首次上传），先 init
        let uid = uploadId;
        if (!uid) {
            const newUid = await initUpload(file, fileMd5, chunks);
            if (!newUid)
                return; // 秒传或失败
            uid = newUid;
        }
        setStatus('uploading');
        const failCount = await uploadAllChunks(file, uid, chunks);
        if (pausedRef.current) {
            setStatus('paused');
            return;
        }
        if (failCount > 0) {
            message.error(`${failCount} 个分片上传失败，可点「继续」重试`);
            setStatus('paused');
            return;
        }
        // 所有片上传完成，调 merge
        setStatus('merging');
        try {
            const formData = new FormData();
            formData.append('upload_id', uid);
            const { data } = await client.post('/upload/merge', formData);
            setResult(data);
            setStatus('done');
            setTotalProgress(100);
            message.success('上传合并成功！');
        }
        catch (err) {
            message.error(err?.response?.data?.detail ?? '合并失败');
            setStatus('paused');
        }
    };
    // ── 暂停 ──────────────────────────────────────────────────────────────────
    const pauseUpload = () => {
        pausedRef.current = true;
        // 中断所有正在上传的请求
        abortControllersRef.current.forEach((ac) => ac.abort());
        abortControllersRef.current.clear();
        setStatus('paused');
        message.info('已暂停，点「继续」可恢复');
    };
    // ── 重置 ──────────────────────────────────────────────────────────────────
    const reset = () => {
        pausedRef.current = true;
        abortControllersRef.current.forEach((ac) => ac.abort());
        abortControllersRef.current.clear();
        setFile(null);
        setFileMd5('');
        setUploadId('');
        setChunks([]);
        setStatus('idle');
        setTotalProgress(0);
        setResult(null);
        setHashProgress(0);
    };
    // ── 计算按钮状态 ──────────────────────────────────────────────────────────
    const canStart = file && chunks.length > 0 && (status === 'idle' || status === 'paused');
    const canPause = status === 'uploading';
    const isDone = status === 'done' || status === 'instant';
    // ── Render ────────────────────────────────────────────────────────────────
    return (_jsxs(Space, { direction: "vertical", size: "middle", style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u6F14\u793A\u6B65\u9AA4", description: _jsxs("ol", { style: { margin: 0, paddingLeft: 20 }, children: [_jsx("li", { children: "\u9009\u62E9\u4EFB\u610F\u6587\u4EF6\uFF08\u5EFA\u8BAE 200KB~2MB\uFF0C\u770B\u5206\u7247\u6548\u679C\uFF09" }), _jsx("li", { children: "\u70B9\u300C\u5F00\u59CB\u4E0A\u4F20\u300D\uFF0C\u89C2\u5BDF\u5206\u7247\u65B9\u5757\u4ECE\u7070\u2192\u84DD\u2192\u7EFF" }), _jsx("li", { children: "\u4E0A\u4F20\u9014\u4E2D\u70B9\u300C\u6682\u505C\u300D\uFF0C\u518D\u70B9\u300C\u7EE7\u7EED\u300D\uFF0C\u770B\u65AD\u70B9\u7EED\u4F20" }), _jsx("li", { children: "\u4E0A\u4F20\u540C\u4E00\u6587\u4EF6\u7B2C\u4E8C\u6B21\uFF0C\u89C2\u5BDF\u79D2\u4F20\u6548\u679C\uFF08\u540E\u7AEF MD5 \u53BB\u91CD\uFF09" })] }) }), !file ? (_jsxs(Dragger, { multiple: false, beforeUpload: (f) => {
                    onFileSelect(f);
                    return false; // 阻止 antd 自动上传
                }, showUploadList: false, style: { padding: '20px 0' }, children: [_jsx("p", { className: "ant-upload-drag-icon", children: _jsx(InboxOutlined, {}) }), _jsx("p", { className: "ant-upload-text", children: "\u70B9\u51FB\u6216\u62D6\u62FD\u6587\u4EF6\u5230\u6B64\u533A\u57DF" }), _jsx("p", { className: "ant-upload-hint", children: "\u652F\u6301\u4EFB\u610F\u6587\u4EF6\uFF0C\u5EFA\u8BAE 200KB~5MB \u89C2\u5BDF\u5206\u7247\u6548\u679C\u3002\u6F14\u793A\u5206\u7247\u5927\u5C0F\uFF1A50KB/\u7247\u3002" })] })) : (_jsx(Card, { size: "small", title: "\u5DF2\u9009\u6587\u4EF6", children: _jsxs(Row, { gutter: 16, children: [_jsx(Col, { xs: 24, sm: 12, children: _jsxs(Space, { direction: "vertical", size: 2, children: [_jsx(Text, { strong: true, children: file.name }), _jsxs(Text, { type: "secondary", children: ["\u5927\u5C0F\uFF1A", formatSize(file.size)] }), _jsxs(Text, { type: "secondary", children: ["\u5206\u7247\u6570\uFF1A", chunks.length, " \u7247\uFF08", formatSize(CHUNK_SIZE), "/\u7247\uFF09"] }), fileMd5 && (_jsxs(Text, { type: "secondary", copyable: true, style: { fontSize: 12 }, children: ["MD5\uFF08SHA-256 \u524D16\u5B57\u8282\uFF09\uFF1A", fileMd5] })), uploadId && (_jsxs(Text, { type: "secondary", style: { fontSize: 12 }, children: ["upload_id\uFF1A", uploadId] }))] }) }), _jsx(Col, { xs: 24, sm: 12, children: _jsxs(Space, { wrap: true, children: [canStart && (_jsx(Button, { type: "primary", icon: _jsx(PlayCircleOutlined, {}), onClick: startUpload, children: status === 'paused' ? '继续' : '开始上传' })), canPause && (_jsx(Button, { icon: _jsx(PauseCircleOutlined, {}), onClick: pauseUpload, children: "\u6682\u505C" })), _jsx(Button, { icon: _jsx(ReloadOutlined, {}), onClick: reset, children: "\u91CD\u7F6E" })] }) })] }) })), status === 'hashing' && (_jsx(Card, { size: "small", children: _jsxs(Space, { children: [_jsx(Spin, { size: "small" }), _jsx(Text, { children: "\u6B63\u5728\u8BA1\u7B97\u5206\u7247 MD5\u2026" }), _jsx(Progress, { percent: hashProgress, size: "small", style: { width: 200 } })] }) })), chunks.length > 0 && (_jsxs(Card, { size: "small", title: "\u5206\u7247\u72B6\u6001", children: [_jsx(ChunkGrid, { chunks: chunks }), _jsx(Divider, { style: { margin: '12px 0' } }), _jsxs(Row, { gutter: 16, align: "middle", children: [_jsx(Col, { span: 18, children: _jsx(Progress, { percent: totalProgress, status: status === 'done' || status === 'instant'
                                        ? 'success'
                                        : status === 'paused'
                                            ? 'exception'
                                            : 'active', strokeColor: status === 'uploading'
                                        ? { from: '#3b82f6', to: '#10b981' }
                                        : undefined }) }), _jsx(Col, { span: 6, children: _jsxs(Tag, { color: isDone
                                        ? 'green'
                                        : status === 'uploading' || status === 'merging'
                                            ? 'blue'
                                            : status === 'paused'
                                                ? 'orange'
                                                : 'default', icon: isDone ? (_jsx(CheckCircleOutlined, {})) : status === 'uploading' || status === 'merging' ? (_jsx(CloudUploadOutlined, {})) : status === 'instant' ? (_jsx(ThunderboltOutlined, {})) : undefined, children: [status === 'idle' && '等待上传', status === 'hashing' && '计算 MD5…', status === 'initing' && '初始化…', status === 'uploading' && `上传中 ${totalProgress}%`, status === 'paused' && `已暂停 ${totalProgress}%`, status === 'merging' && '合并中…', status === 'done' && '上传完成', status === 'instant' && '秒传成功'] }) })] })] })), result && (_jsx(Card, { size: "small", title: _jsx(Space, { children: result.instant ? (_jsxs(_Fragment, { children: [_jsx(ThunderboltOutlined, { style: { color: '#f59e0b' } }), _jsx(Text, { strong: true, style: { color: '#f59e0b' }, children: "\u79D2\u4F20\u6210\u529F" })] })) : (_jsxs(_Fragment, { children: [_jsx(CheckCircleOutlined, { style: { color: '#10b981' } }), _jsx(Text, { strong: true, style: { color: '#10b981' }, children: "\u4E0A\u4F20\u5B8C\u6210" })] })) }), style: { borderTop: '3px solid #10b981' }, children: _jsxs(Space, { direction: "vertical", size: 4, children: [_jsxs(Text, { children: ["\u6587\u4EF6\u540D\uFF1A", _jsx("b", { children: result.filename })] }), _jsxs(Text, { children: ["\u6587\u4EF6\u5927\u5C0F\uFF1A", _jsx("b", { children: formatSize(result.file_size) })] }), _jsxs(Text, { children: ["\u6587\u4EF6 MD5\uFF1A", _jsx(Text, { code: true, copyable: true, children: result.file_md5 })] }), _jsxs(Text, { children: ["Upload ID\uFF1A", _jsx(Text, { code: true, copyable: true, children: result.upload_id })] }), result.instant && (_jsx(Alert, { type: "warning", showIcon: true, icon: _jsx(ThunderboltOutlined, {}), message: "\u79D2\u4F20\u539F\u7406\uFF1A\u670D\u52A1\u7AEF\u5DF2\u5B58\u5728\u76F8\u540C MD5 \u7684\u6587\u4EF6\uFF0C\u76F4\u63A5\u590D\u7528\uFF0C\u65E0\u9700\u91CD\u65B0\u4E0A\u4F20\u4EFB\u4F55\u5206\u7247\u3002", style: { marginTop: 8 } }))] }) })), _jsxs(Card, { size: "small", title: "\u63A5\u53E3\u8BF4\u660E", style: { background: '#f9fafb' }, children: [_jsxs(Paragraph, { style: { marginBottom: 4, fontSize: 12 }, children: [_jsx(Text, { code: true, children: "POST /api/upload/init" }), _jsx(Text, { type: "secondary", children: " \u2014 \u521D\u59CB\u5316\u4E0A\u4F20\uFF0C\u8FD4\u56DE upload_id\uFF08\u6216\u79D2\u4F20\u6807\u8BB0\uFF09" })] }), _jsxs(Paragraph, { style: { marginBottom: 4, fontSize: 12 }, children: [_jsx(Text, { code: true, children: "POST /api/upload/chunk" }), _jsx(Text, { type: "secondary", children: " \u2014 \u4E0A\u4F20\u5355\u4E2A\u5206\u7247\uFF08FormData\uFF0C\u542B chunk_md5 \u6821\u9A8C\uFF09" })] }), _jsxs(Paragraph, { style: { marginBottom: 4, fontSize: 12 }, children: [_jsx(Text, { code: true, children: "POST /api/upload/merge" }), _jsx(Text, { type: "secondary", children: " \u2014 \u6240\u6709\u5206\u7247\u4E0A\u4F20\u5B8C\u540E\u89E6\u53D1\u5408\u5E76" })] }), _jsxs(Paragraph, { style: { marginBottom: 0, fontSize: 12 }, children: [_jsxs(Text, { code: true, children: ["GET /api/upload/progress/", '{upload_id}'] }), _jsx(Text, { type: "secondary", children: " \u2014 \u67E5\u8BE2\u4E0A\u4F20\u8FDB\u5EA6\uFF08\u65AD\u70B9\u7EED\u4F20\u65F6\u590D\u67E5\u5DF2\u4F20\u5206\u7247\uFF09" })] })] })] }));
}
export default function UploadPage() {
    return (_jsx(SceneShell, { title: "\u5206\u7247\u4E0A\u4F20 & \u65AD\u70B9\u7EED\u4F20", icon: "\uD83D\uDCE6", demo: _jsx(Demo, {}), doc: doc, steps: steps }));
}
