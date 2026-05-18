import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Empty, List, Space, Tag, Typography, message as antMsg } from 'antd';
import { BellOutlined, CheckOutlined, SendOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
const TYPE_COLOR = {
    info: 'blue', success: 'green', warning: 'orange', error: 'red',
};
const TYPE_LABEL = {
    info: '通知', success: '成功', warning: '警告', error: '错误',
};
function Demo() {
    const { accessToken, user } = useAuthStore();
    const [items, setItems] = useState([]);
    const [unread, setUnread] = useState(0);
    const [connected, setConnected] = useState(false);
    const [sending, setSending] = useState(false);
    const [marking, setMarking] = useState(false);
    const esRef = useRef(null);
    const fetchList = async () => {
        try {
            const { data } = await client.get('/notification/list');
            setItems(data.items);
            setUnread(data.unread_count);
        }
        catch { /* ignore */ }
    };
    useEffect(() => {
        fetchList();
        if (!accessToken)
            return;
        const url = `/api/notification/stream?token=${encodeURIComponent(accessToken)}`;
        const es = new EventSource(url);
        esRef.current = es;
        es.onopen = () => setConnected(true);
        es.onmessage = (e) => {
            try {
                const msg = JSON.parse(e.data);
                if (msg.type === 'heartbeat' || msg.type === 'connected') {
                    if (msg.unread_count !== undefined)
                        setUnread(msg.unread_count);
                    return;
                }
                setUnread(msg.unread_count ?? 0);
                setItems(prev => [msg, ...prev].slice(0, 50));
            }
            catch { /* ignore */ }
        };
        es.onerror = () => setConnected(false);
        return () => { es.close(); esRef.current = null; };
    }, [accessToken]);
    const sendDemo = async () => {
        setSending(true);
        try {
            await client.post('/notification/demo/send-batch');
            antMsg.success('已发送 4 条演示通知，稍等 SSE 推送');
        }
        catch (e) {
            antMsg.error(e?.response?.data?.detail ?? '发送失败');
        }
        finally {
            setSending(false);
        }
    };
    const markRead = async (ids) => {
        setMarking(true);
        try {
            await client.post('/notification/read', { ids });
            setItems(prev => prev.map(i => ids.includes(i.id) ? { ...i, is_read: true } : i));
            setUnread(prev => Math.max(0, prev - ids.filter(id => !items.find(i => i.id === id)?.is_read).length));
            await fetchList();
        }
        finally {
            setMarking(false);
        }
    };
    const markAllRead = () => markRead([]);
    const unreadItems = items.filter(i => !i.is_read);
    return (_jsxs(Space, { direction: "vertical", size: "large", style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u6F14\u793A\u6B65\u9AA4", description: "\u70B9\u300C\u53D1\u9001\u6F14\u793A\u901A\u77E5\u300D\uFF0C\u9876\u90E8\u94C3\u94DB\u6570\u5B57\u7ACB\u5373\u53D8\u5316\uFF08SSE \u5B9E\u65F6\u63A8\u9001\uFF09\u3002\u70B9\u6761\u76EE\u53F3\u4FA7\u300C\u5DF2\u8BFB\u300D\u6309\u94AE\uFF0C\u94C3\u94DB\u51CF\u5C11\u3002" }), _jsx(Card, { size: "small", title: "\u5B9E\u65F6\u672A\u8BFB\u72B6\u6001\uFF08\u6A21\u62DF\u9876\u680F\u94C3\u94DB\uFF09", children: _jsxs(Space, { size: "large", align: "center", children: [_jsx(Badge, { count: unread, overflowCount: 99, children: _jsx(BellOutlined, { style: { fontSize: 36, color: unread > 0 ? '#ef4444' : '#9ca3af' } }) }), _jsxs("div", { children: [_jsx("div", { style: { fontWeight: 600, fontSize: 16 }, children: unread > 0 ? `${unread} 条未读消息` : '暂无未读' }), _jsxs(Text, { type: "secondary", style: { fontSize: 12 }, children: ["SSE \u72B6\u6001\uFF1A", connected
                                            ? _jsx("span", { style: { color: '#10b981' }, children: "\u25CF \u5DF2\u8FDE\u63A5\uFF0C\u5B9E\u65F6\u63A8\u9001\u4E2D" })
                                            : _jsx("span", { style: { color: '#9ca3af' }, children: "\u25CB \u672A\u8FDE\u63A5" })] })] })] }) }), _jsxs(Card, { size: "small", title: "\u64CD\u4F5C", children: [_jsxs(Space, { children: [_jsx(Button, { type: "primary", icon: _jsx(SendOutlined, {}), loading: sending, onClick: sendDemo, children: "\u53D1\u9001\u6F14\u793A\u901A\u77E5\uFF084 \u6761\uFF09" }), _jsx(Button, { icon: _jsx(CheckOutlined, {}), loading: marking, disabled: unreadItems.length === 0, onClick: markAllRead, children: "\u5168\u90E8\u5DF2\u8BFB" })] }), _jsx("div", { style: { marginTop: 8 }, children: _jsxs(Text, { type: "secondary", style: { fontSize: 12 }, children: ["\u5F53\u524D\u7528\u6237\uFF1A", _jsx("b", { children: user?.username }), "\uFF08\u901A\u77E5\u53D1\u7ED9\u81EA\u5DF1\uFF09"] }) })] }), _jsx(Card, { size: "small", title: `消息列表（${items.length} 条）`, children: items.length === 0 ? (_jsx(Empty, { description: "\u6682\u65E0\u901A\u77E5\uFF0C\u70B9\u4E0A\u65B9\u6309\u94AE\u53D1\u9001" })) : (_jsx(List, { size: "small", dataSource: items, renderItem: (item) => (_jsx(List.Item, { style: { background: item.is_read ? '#fff' : '#fafffe', borderLeft: item.is_read ? '3px solid transparent' : '3px solid #4f46e5' }, actions: [
                            !item.is_read && (_jsx(Button, { size: "small", type: "text", onClick: () => markRead([item.id]), children: "\u6807\u4E3A\u5DF2\u8BFB" }, "read")),
                        ].filter(Boolean), children: _jsx(List.Item.Meta, { title: _jsxs(Space, { children: [_jsx(Tag, { color: TYPE_COLOR[item.type], children: TYPE_LABEL[item.type] }), _jsx("span", { style: { fontWeight: item.is_read ? 400 : 600 }, children: item.title }), !item.is_read && _jsx(Badge, { status: "processing" })] }), description: _jsxs("div", { children: [_jsx("div", { style: { color: '#374151', marginBottom: 4 }, children: item.content }), _jsxs(Text, { type: "secondary", style: { fontSize: 11 }, children: [new Date(item.created_at).toLocaleString(), item.link && _jsxs(_Fragment, { children: [" \u00B7 ", _jsx("a", { href: item.link, children: "\u67E5\u770B\u8BE6\u60C5 \u2192" })] })] })] }) }) })) })) }), _jsx(Card, { size: "small", title: "\u6280\u672F\u5B9E\u73B0\u8BF4\u660E", styles: { body: { padding: '12px 16px' } }, children: _jsx(Space, { direction: "vertical", size: 4, style: { width: '100%' }, children: [
                        ['未读计数', 'Redis HASH（HINCRBY），O(1) 读写，比 COUNT(*) 快 100 倍'],
                        ['实时推送', 'Server-Sent Events（SSE），单向推送，比 WebSocket 轻量'],
                        ['持久化', 'SQLite notification 表，断线重连后可拉历史消息'],
                        ['多标签页', '同一用户的多个 SSE 连接共享同一个 user_id 的 Queue 列表'],
                    ].map(([key, val]) => (_jsxs("div", { style: { display: 'flex', gap: 8, fontSize: 13 }, children: [_jsx(Tag, { style: { flexShrink: 0 }, children: key }), _jsx(Text, { type: "secondary", children: val })] }, key))) }) })] }));
}
export default function NotificationPage() {
    return _jsx(SceneShell, { title: "\u6D88\u606F\u901A\u77E5\u4E2D\u5FC3", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
