import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Col, Empty, Form, InputNumber, Progress, Row, Space, Statistic, Table, Tag, Typography, message, } from 'antd';
import { FireOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { seckillApi } from '@/api/seckill';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
function statusOf(act) {
    const now = Date.now();
    const s = new Date(act.start_at).getTime();
    const e = new Date(act.end_at).getTime();
    if (now < s)
        return { text: '未开始', color: 'default', running: false };
    if (now >= e)
        return { text: '已结束', color: 'red', running: false };
    if (act.remaining <= 0)
        return { text: '售罄', color: 'orange', running: false };
    return { text: '抢购中', color: 'green', running: true };
}
function Countdown({ to }) {
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, []);
    const target = new Date(to).getTime();
    const left = Math.max(0, Math.floor((target - now) / 1000));
    const m = Math.floor(left / 60).toString().padStart(2, '0');
    const s = (left % 60).toString().padStart(2, '0');
    return (_jsxs("span", { children: [m, ":", s] }));
}
function Demo() {
    const { user } = useAuthStore();
    const isAdmin = user?.roles.includes('admin');
    const [activities, setActivities] = useState([]);
    const [orders, setOrders] = useState([]);
    const [pending, setPending] = useState({});
    const [warmupLoading, setWarmupLoading] = useState(false);
    const timerRef = useRef(null);
    const refresh = async () => {
        try {
            const acts = await seckillApi.activities();
            setActivities(acts);
            const myOrders = await seckillApi.myOrders();
            setOrders(myOrders);
        }
        catch {
            /* 忽略,可能是首次进入还没数据 */
        }
    };
    useEffect(() => {
        refresh();
        timerRef.current = window.setInterval(refresh, 1000);
        return () => {
            if (timerRef.current)
                window.clearInterval(timerRef.current);
        };
    }, []);
    const grab = async (act) => {
        if (pending[act.id])
            return;
        setPending((p) => ({ ...p, [act.id]: true }));
        try {
            const r = await seckillApi.join(act.id);
            message.success(`✅ ${r.message},订单号 ${r.order_no.slice(0, 8)}…`);
            refresh();
        }
        catch (e) {
            const body = e?.response?.data?.detail;
            const text = typeof body === 'string' ? body : body?.message ?? '抢购失败';
            message.error(`❌ ${text}`);
        }
        finally {
            setTimeout(() => setPending((p) => ({ ...p, [act.id]: false })), 500);
        }
    };
    const onWarmup = async (vals) => {
        setWarmupLoading(true);
        try {
            await seckillApi.warmup({ ...vals, name: 'iPhone 16 Pro 限时秒杀' });
            message.success('活动已发布,库存已写入 Redis');
            refresh();
        }
        catch (e) {
            message.error(e?.response?.data?.detail ?? '预热失败');
        }
        finally {
            setWarmupLoading(false);
        }
    };
    return (_jsxs(Space, { direction: "vertical", size: "large", style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u6F14\u793A\u6B65\u9AA4", description: _jsxs("ol", { style: { margin: 0, paddingLeft: 20 }, children: [_jsx("li", { children: "\u7528 admin \u8D26\u53F7\u9884\u70ED\u4E00\u4E2A\u6D3B\u52A8(\u5E93\u5B58\u586B 3 \u770B\u6548\u679C)" }), _jsx("li", { children: "\u5F00\u4E24\u4E2A\u65E0\u75D5\u7A97\u53E3,\u4E00\u4E2A\u767B user / \u4E00\u4E2A\u767B admin,\u540C\u65F6\u70B9\u62A2" }), _jsx("li", { children: "\u89C2\u5BDF:\u4E0D\u8D85\u5356\u3001\u4E0D\u91CD\u590D\u3001\u5269\u4F59\u5E93\u5B58\u5B9E\u65F6\u5237\u65B0" })] }) }), isAdmin && (_jsxs(Card, { title: "\uD83D\uDD25 \u7BA1\u7406\u5458\u9884\u70ED\u6D3B\u52A8", size: "small", children: [_jsxs(Form, { layout: "inline", initialValues: { stock: 3, duration_seconds: 60, start_in_seconds: 0 }, onFinish: onWarmup, children: [_jsx(Form.Item, { name: "stock", label: "\u5E93\u5B58", children: _jsx(InputNumber, { min: 1, max: 1000 }) }), _jsx(Form.Item, { name: "start_in_seconds", label: "N \u79D2\u540E\u5F00\u59CB", children: _jsx(InputNumber, { min: 0, max: 3600 }) }), _jsx(Form.Item, { name: "duration_seconds", label: "\u6301\u7EED(\u79D2)", children: _jsx(InputNumber, { min: 10, max: 3600 }) }), _jsx(Form.Item, { children: _jsx(Button, { type: "primary", htmlType: "submit", loading: warmupLoading, icon: _jsx(FireOutlined, {}), children: "\u53D1\u5E03\u6D3B\u52A8" }) })] }), _jsxs(Text, { type: "secondary", style: { fontSize: 12 }, children: ["\u7B49\u4EF7 cURL: ", _jsx("code", { children: "POST /api/seckill/admin/warmup" }), " \u00B7 \u540E\u7AEF\u4F1A\u628A\u5E93\u5B58\u5199\u5165 Redis \u5E76\u5B58\u6D3B\u52A8\u5143\u4FE1\u606F"] })] })), _jsx(Card, { title: _jsxs(Space, { children: [_jsx(ThunderboltOutlined, { style: { color: '#ef4444' } }), " \u8FDB\u884C\u4E2D\u7684\u79D2\u6740"] }), extra: _jsx(Button, { icon: _jsx(ReloadOutlined, {}), size: "small", onClick: refresh, children: "\u5237\u65B0" }), children: activities.length === 0 ? (_jsx(Empty, { description: "\u8FD8\u6CA1\u6709\u6D3B\u52A8,\u70B9\u4E0A\u65B9\u6309\u94AE\u53D1\u5E03\u4E00\u4E2A" })) : (_jsx(Row, { gutter: [16, 16], children: activities.map((a) => {
                        const st = statusOf(a);
                        const progress = a.total_stock > 0 ? Math.round(((a.total_stock - a.remaining) / a.total_stock) * 100) : 0;
                        return (_jsx(Col, { xs: 24, sm: 12, md: 8, children: _jsxs(Card, { size: "small", style: { background: st.running ? '#fff7ed' : '#fafafa' }, title: _jsxs(Space, { children: [_jsx(Badge, { status: st.running ? 'processing' : 'default' }), a.name] }), extra: _jsx(Tag, { color: st.color, children: st.text }), children: [_jsx(Statistic, { title: "\u00A5", value: (a.price_cents / 100).toFixed(2), precision: 2, valueStyle: { color: '#ef4444', fontSize: 20 } }), _jsxs("div", { style: { marginTop: 8 }, children: [_jsxs(Text, { type: "secondary", children: ["\u5269\u4F59:", _jsx("b", { style: { color: a.remaining > 0 ? '#10b981' : '#ef4444' }, children: a.remaining }), " / ", a.total_stock] }), _jsx(Progress, { percent: progress, size: "small", status: a.remaining === 0 ? 'exception' : 'active' })] }), _jsx("div", { style: { marginTop: 8, fontSize: 12, color: '#6b7280' }, children: Date.now() < new Date(a.start_at).getTime() ? (_jsxs("span", { children: ["\u5F00\u59CB\u5012\u8BA1\u65F6: ", _jsx(Countdown, { to: a.start_at })] })) : Date.now() < new Date(a.end_at).getTime() ? (_jsxs("span", { children: ["\u7ED3\u675F\u5012\u8BA1\u65F6: ", _jsx(Countdown, { to: a.end_at })] })) : (_jsx("span", { children: "\u6D3B\u52A8\u5DF2\u7ED3\u675F" })) }), _jsx(Button, { type: "primary", danger: true, block: true, style: { marginTop: 12 }, disabled: !st.running, loading: pending[a.id], onClick: () => grab(a), children: st.running ? '立即抢购' : st.text })] }) }, a.id));
                    }) })) }), _jsx(Card, { title: "\uD83D\uDCE6 \u6211\u7684\u8BA2\u5355", size: "small", children: _jsx(Table, { size: "small", rowKey: "id", dataSource: orders, pagination: { pageSize: 5 }, locale: { emptyText: '还没有订单' }, columns: [
                        { title: '订单号', dataIndex: 'order_no', key: 'order_no', render: (v) => _jsxs("code", { children: [v.slice(0, 16), "\u2026"] }) },
                        { title: '商品 ID', dataIndex: 'product_id', key: 'product_id' },
                        { title: '状态', dataIndex: 'status', key: 'status', render: (s) => _jsx(Tag, { color: "blue", children: s }) },
                        { title: '创建时间', dataIndex: 'created_at', key: 'created_at' },
                    ] }) })] }));
}
export default function SeckillPage() {
    return _jsx(SceneShell, { title: "\u9650\u65F6\u79D2\u6740", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
