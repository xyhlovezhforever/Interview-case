import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { useEffect, useRef, useState, useCallback } from 'react';
import { Avatar, Badge, Button, Card, Input, List, Space, Tag, Typography, Tooltip } from 'antd';
import { SendOutlined, UserOutlined, WifiOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { chatApi } from '@/api/chat';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
const { TextArea } = Input;
function Demo() {
    const { accessToken, user } = useAuthStore();
    const [messages, setMessages] = useState([]);
    const [online, setOnline] = useState([]);
    const [status, setStatus] = useState('connecting');
    const [draft, setDraft] = useState('');
    const wsRef = useRef(null);
    const retryRef = useRef(0);
    const heartbeatRef = useRef(null);
    const listRef = useRef(null);
    const scrollToBottom = () => {
        requestAnimationFrame(() => {
            if (listRef.current)
                listRef.current.scrollTop = listRef.current.scrollHeight;
        });
    };
    const connect = useCallback(() => {
        if (!accessToken)
            return;
        setStatus('connecting');
        const url = `ws://${location.host}/api/chat/ws?token=${encodeURIComponent(accessToken)}&room_id=lobby`;
        const ws = new WebSocket(url);
        wsRef.current = ws;
        ws.onopen = () => {
            setStatus('open');
            retryRef.current = 0;
            // 心跳 25s 一次
            if (heartbeatRef.current)
                window.clearInterval(heartbeatRef.current);
            heartbeatRef.current = window.setInterval(() => {
                if (ws.readyState === WebSocket.OPEN)
                    ws.send(JSON.stringify({ type: 'ping' }));
            }, 25000);
        };
        ws.onmessage = (e) => {
            try {
                const data = JSON.parse(e.data);
                if (data.type === 'pong')
                    return;
                if (data.type === 'system' && data.online) {
                    setOnline(data.online);
                }
                setMessages((prev) => [...prev, data]);
                scrollToBottom();
            }
            catch {
                /* ignore */
            }
        };
        ws.onclose = () => {
            setStatus('closed');
            if (heartbeatRef.current) {
                window.clearInterval(heartbeatRef.current);
                heartbeatRef.current = null;
            }
            // 指数退避重连: 1s 2s 4s ... 最多 30s
            const delay = Math.min(30000, 1000 * 2 ** retryRef.current++);
            window.setTimeout(connect, delay);
        };
        ws.onerror = () => {
            ws.close();
        };
    }, [accessToken]);
    useEffect(() => {
        // 进入页面先拉历史
        chatApi.history('lobby', 50).then((history) => {
            setMessages(history.map((m) => ({ type: 'message', ...m })));
            scrollToBottom();
        });
        connect();
        return () => {
            if (heartbeatRef.current)
                window.clearInterval(heartbeatRef.current);
            wsRef.current?.close();
            wsRef.current = null;
        };
    }, [connect]);
    const sendMessage = () => {
        const content = draft.trim();
        if (!content || wsRef.current?.readyState !== WebSocket.OPEN)
            return;
        wsRef.current.send(JSON.stringify({ type: 'message', content }));
        setDraft('');
    };
    return (_jsxs("div", { style: { display: 'flex', gap: 16, height: 'calc(100vh - 280px)' }, children: [_jsxs(Card, { size: "small", title: _jsxs(Space, { children: [_jsx(Badge, { status: status === 'open' ? 'success' : status === 'connecting' ? 'processing' : 'error' }), "\u516C\u5171\u5927\u5385 (lobby)", _jsx(Tag, { color: status === 'open' ? 'green' : status === 'connecting' ? 'blue' : 'red', children: status === 'open' ? '已连接' : status === 'connecting' ? '连接中' : '已断开' })] }), style: { flex: 1, display: 'flex', flexDirection: 'column' }, styles: { body: { flex: 1, display: 'flex', flexDirection: 'column', padding: 0 } }, children: [_jsx("div", { ref: listRef, style: { flex: 1, overflowY: 'auto', padding: '12px 16px', background: '#fafafa' }, children: messages.map((m, i) => {
                            if (m.type === 'system') {
                                return (_jsxs("div", { style: { textAlign: 'center', color: '#9ca3af', fontSize: 12, margin: '8px 0' }, children: [m.display_name || m.username, " ", m.event === 'join' ? '加入' : '离开', "\u4E86\u5927\u5385"] }, i));
                            }
                            const isSelf = m.user_id === user?.id;
                            return (_jsxs("div", { style: {
                                    display: 'flex',
                                    flexDirection: isSelf ? 'row-reverse' : 'row',
                                    marginBottom: 12,
                                    gap: 8,
                                }, children: [_jsx(Avatar, { icon: _jsx(UserOutlined, {}), style: { background: isSelf ? '#4f46e5' : '#10b981', flexShrink: 0 } }), _jsxs("div", { style: { maxWidth: '70%' }, children: [_jsxs("div", { style: { fontSize: 11, color: '#6b7280', marginBottom: 2, textAlign: isSelf ? 'right' : 'left' }, children: [m.username, " \u00B7 ", m.ts ? new Date(m.ts).toLocaleTimeString() : ''] }), _jsx("div", { style: {
                                                    background: isSelf ? '#4f46e5' : '#fff',
                                                    color: isSelf ? '#fff' : '#1f2937',
                                                    padding: '8px 12px',
                                                    borderRadius: 8,
                                                    whiteSpace: 'pre-wrap',
                                                    wordBreak: 'break-word',
                                                    boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                                                }, children: m.content })] })] }, `${m.id ?? i}`));
                        }) }), _jsx("div", { style: { borderTop: '1px solid #f0f0f0', padding: 12, background: '#fff' }, children: _jsxs(Space.Compact, { style: { width: '100%' }, children: [_jsx(TextArea, { value: draft, onChange: (e) => setDraft(e.target.value), placeholder: status === 'open' ? '输入消息,Enter 发送,Shift+Enter 换行' : '连接中...', autoSize: { minRows: 1, maxRows: 4 }, onPressEnter: (e) => {
                                        if (!e.shiftKey) {
                                            e.preventDefault();
                                            sendMessage();
                                        }
                                    }, disabled: status !== 'open' }), _jsx(Button, { type: "primary", icon: _jsx(SendOutlined, {}), onClick: sendMessage, disabled: status !== 'open' || !draft.trim(), children: "\u53D1\u9001" })] }) })] }), _jsxs(Card, { size: "small", title: _jsxs(Space, { children: [_jsx(WifiOutlined, {}), " \u5728\u7EBF\u7528\u6237 (", online.length, ")"] }), style: { width: 220 }, children: [_jsx(List, { size: "small", dataSource: online, locale: { emptyText: '暂无在线用户' }, renderItem: (u) => (_jsx(List.Item, { children: _jsxs(Space, { children: [_jsx(Avatar, { size: "small", icon: _jsx(UserOutlined, {}), style: { background: u.user_id === user?.id ? '#4f46e5' : '#10b981' } }), _jsx(Text, { children: u.display_name || u.username }), u.user_id === user?.id && _jsx(Tag, { color: "purple", children: "\u6211" })] }) })) }), _jsx("div", { style: { marginTop: 12 }, children: _jsx(Tooltip, { title: "\u6253\u5F00\u7B2C\u4E8C\u4E2A\u65E0\u75D5\u7A97\u53E3\u767B\u5F55\u53E6\u4E00\u4E2A\u8D26\u53F7\u5373\u53EF\u770B\u5230\u6548\u679C", children: _jsx(Text, { type: "secondary", style: { fontSize: 11 }, children: "\uD83D\uDCA1 \u8BD5\u8BD5\u5F00\u591A\u4E2A\u7A97\u53E3" }) }) })] })] }));
}
export default function ChatPage() {
    return _jsx(SceneShell, { title: "\u5B9E\u65F6\u804A\u5929", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
