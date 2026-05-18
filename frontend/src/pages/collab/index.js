import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Badge, Button, Card, Input, Space, Tag, Tooltip, Typography } from 'antd';
import { TeamOutlined, UserOutlined, WifiOutlined } from '@ant-design/icons';
import * as Y from 'yjs';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
const { TextArea } = Input;
function bytesToB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++)
        s += String.fromCharCode(bytes[i]);
    return btoa(s);
}
function b64ToBytes(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++)
        out[i] = s.charCodeAt(i);
    return out;
}
function Demo() {
    const { accessToken, user } = useAuthStore();
    const [room, setRoom] = useState('default');
    const [activeRoom, setActiveRoom] = useState('default');
    const [status, setStatus] = useState('connecting');
    const [online, setOnline] = useState([]);
    const [text, setText] = useState('');
    const [systemMsg, setSystemMsg] = useState('');
    const docRef = useRef(null);
    const wsRef = useRef(null);
    const localOriginRef = useRef({}); // 区分本地/远端修改
    const retryRef = useRef(0);
    const heartbeatRef = useRef(null);
    const applyingRemoteRef = useRef(false);
    const wsUrl = useMemo(() => {
        if (!accessToken)
            return null;
        return `ws://${location.host}/api/collab/ws?token=${encodeURIComponent(accessToken)}&room=${encodeURIComponent(activeRoom)}`;
    }, [accessToken, activeRoom]);
    // 建立 Y.Doc + WebSocket 连接
    useEffect(() => {
        if (!wsUrl)
            return;
        // 每次切房间重建 Y.Doc，避免历史串房间
        const ydoc = new Y.Doc();
        docRef.current = ydoc;
        const ytext = ydoc.getText('content');
        // 本地状态镜像
        setText('');
        setSystemMsg('');
        // 当 ytext 变化时同步到 React state
        const observeFn = () => {
            const value = ytext.toString();
            applyingRemoteRef.current = true;
            setText(value);
            // microtask 后清除标志
            Promise.resolve().then(() => {
                applyingRemoteRef.current = false;
            });
        };
        ytext.observe(observeFn);
        // 监听 doc 更新 → 发到服务器（区分发起方）
        const updateHandler = (update, origin) => {
            // 远端来的 update 不再回发
            if (origin === 'remote')
                return;
            const ws = wsRef.current;
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'update', data: bytesToB64(update) }));
            }
        };
        ydoc.on('update', updateHandler);
        let cancelled = false;
        const connect = () => {
            if (cancelled)
                return;
            setStatus('connecting');
            const ws = new WebSocket(wsUrl);
            wsRef.current = ws;
            ws.onopen = () => {
                setStatus('open');
                retryRef.current = 0;
                if (heartbeatRef.current)
                    window.clearInterval(heartbeatRef.current);
                heartbeatRef.current = window.setInterval(() => {
                    if (ws.readyState === WebSocket.OPEN)
                        ws.send(JSON.stringify({ type: 'ping' }));
                }, 25000);
            };
            ws.onmessage = (e) => {
                let msg;
                try {
                    msg = JSON.parse(e.data);
                }
                catch {
                    return;
                }
                if (msg.type === 'pong')
                    return;
                if (msg.type === 'sync-replay') {
                    const updates = msg.updates || [];
                    Y.transact(ydoc, () => {
                        for (const b64 of updates) {
                            Y.applyUpdate(ydoc, b64ToBytes(b64));
                        }
                    }, 'remote');
                    return;
                }
                if (msg.type === 'update') {
                    Y.applyUpdate(ydoc, b64ToBytes(msg.data), 'remote');
                    return;
                }
                if (msg.type === 'system') {
                    setOnline(msg.online || []);
                    setSystemMsg(`${msg.display_name || msg.username} ${msg.event === 'join' ? '加入了' : '离开了'}房间`);
                    window.setTimeout(() => setSystemMsg(''), 2500);
                }
            };
            ws.onclose = () => {
                setStatus('closed');
                if (heartbeatRef.current) {
                    window.clearInterval(heartbeatRef.current);
                    heartbeatRef.current = null;
                }
                if (cancelled)
                    return;
                const delay = Math.min(30000, 1000 * 2 ** retryRef.current++);
                window.setTimeout(connect, delay);
            };
            ws.onerror = () => ws.close();
        };
        connect();
        return () => {
            cancelled = true;
            if (heartbeatRef.current)
                window.clearInterval(heartbeatRef.current);
            wsRef.current?.close();
            wsRef.current = null;
            ytext.unobserve(observeFn);
            ydoc.off('update', updateHandler);
            ydoc.destroy();
            docRef.current = null;
        };
    }, [wsUrl]);
    // textarea 改动 → 计算 diff 写入 Y.Text
    const onChange = (next) => {
        if (applyingRemoteRef.current)
            return;
        const ydoc = docRef.current;
        if (!ydoc) {
            setText(next);
            return;
        }
        const ytext = ydoc.getText('content');
        const current = ytext.toString();
        if (next === current)
            return;
        // 朴素 diff：找前缀公共部分 + 后缀公共部分，中间段 replace
        let start = 0;
        while (start < current.length && start < next.length && current[start] === next[start])
            start++;
        let endA = current.length;
        let endB = next.length;
        while (endA > start && endB > start && current[endA - 1] === next[endB - 1]) {
            endA--;
            endB--;
        }
        ydoc.transact(() => {
            if (endA > start)
                ytext.delete(start, endA - start);
            if (endB > start)
                ytext.insert(start, next.slice(start, endB));
        }, localOriginRef.current);
        // observe 会同步 setText
    };
    const switchRoom = () => {
        const r = (room || '').trim() || 'default';
        setActiveRoom(r);
    };
    const statusBadge = status === 'open' ? 'success' : status === 'connecting' ? 'processing' : 'error';
    const statusText = status === 'open' ? '已连接' : status === 'connecting' ? '连接中' : '已断开';
    return (_jsxs("div", { style: { display: 'flex', gap: 16, height: 'calc(100vh - 280px)' }, children: [_jsxs(Card, { size: "small", title: _jsxs(Space, { children: [_jsx(Badge, { status: statusBadge }), _jsx(TeamOutlined, {}), " \u623F\u95F4 ", _jsx(Tag, { color: "blue", children: activeRoom }), _jsx(Tag, { color: status === 'open' ? 'green' : status === 'connecting' ? 'blue' : 'red', children: statusText })] }), extra: _jsxs(Space, { children: [_jsx(Input, { size: "small", value: room, onChange: (e) => setRoom(e.target.value), placeholder: "\u5207\u6362\u623F\u95F4\u540D", style: { width: 140 }, onPressEnter: switchRoom }), _jsx(Button, { size: "small", type: "primary", onClick: switchRoom, children: "\u5207\u6362" })] }), style: { flex: 1, display: 'flex', flexDirection: 'column' }, styles: { body: { flex: 1, display: 'flex', flexDirection: 'column', padding: 0 } }, children: [_jsx("div", { style: {
                            padding: '6px 12px',
                            background: '#fafafa',
                            borderBottom: '1px solid #f0f0f0',
                            fontSize: 12,
                            color: '#6b7280',
                            minHeight: 26,
                        }, children: systemMsg || '💡 在两个浏览器窗口打开本页（其中一个无痕），同房间编辑会实时同步' }), _jsx(TextArea, { value: text, onChange: (e) => onChange(e.target.value), placeholder: status === 'open' ? '开始输入，多人会实时看到...' : '连接中...', autoSize: { minRows: 10 }, style: { flex: 1, border: 'none', borderRadius: 0, fontSize: 14, resize: 'none', padding: 16 }, disabled: status === 'closed' }), _jsxs("div", { style: {
                            borderTop: '1px solid #f0f0f0',
                            padding: '6px 12px',
                            fontSize: 11,
                            color: '#9ca3af',
                            background: '#fafbff',
                        }, children: ["\u5B57\u7B26\u6570 ", text.length, " \u00B7 Y.Text CRDT \u00B7 \u589E\u91CF\u6309 base64 \u8D70 WebSocket \u00B7 \u672C\u8FDB\u7A0B\u5185\u5B58\u5E7F\u64AD"] })] }), _jsxs(Card, { size: "small", title: _jsxs(Space, { children: [_jsx(WifiOutlined, {}), " \u5728\u7EBF (", online.length, ")"] }), style: { width: 220 }, children: [online.length === 0 ? (_jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: "\u6682\u65E0\uFF08\u542B\u4F60\u81EA\u5DF1\u4E5F\u672A\u4E0A\u62A5\uFF09" })) : (online.map((u) => (_jsxs("div", { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }, children: [_jsx(Avatar, { size: "small", icon: _jsx(UserOutlined, {}), style: { background: u.color } }), _jsx(Text, { style: { fontSize: 13 }, children: u.display_name || u.username }), u.user_id === user?.id && _jsx(Tag, { color: "purple", children: "\u6211" })] }, u.user_id)))), _jsx("div", { style: { marginTop: 12, borderTop: '1px dashed #e5e7eb', paddingTop: 8 }, children: _jsx(Tooltip, { title: "\u540C\u4E00\u8D26\u53F7\u5728\u591A\u7A97\u53E3\u4E5F\u53EF\u4EE5\u6F14\u793A\uFF0C\u4F46\u5EFA\u8BAE\u65E0\u75D5\u7A97\u53E3\u6362\u8D26\u53F7", children: _jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: "\uD83D\uDCA1 \u8BD5\u8BD5\u65AD\u7F51 5s \u540E\u6539\u6587\u5B57\uFF0C\u518D\u6062\u590D\u7F51\u7EDC \u2014 Yjs \u4F1A\u81EA\u52A8\u5408\u5E76" }) }) })] })] }));
}
export default function CollabPage() {
    return _jsx(SceneShell, { title: "\u534F\u540C\u7F16\u8F91\uFF08Yjs + WebSocket\uFF09", icon: "\uD83E\uDD1D", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
