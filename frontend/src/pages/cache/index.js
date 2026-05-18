import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Progress, Row, Space, Statistic, Table, Tag, Typography, message } from 'antd';
import { DeleteOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
function Demo() {
    const [stats, setStats] = useState({ hit: 0, miss: 0, fallback: 0, total: 0, hit_rate: '0%' });
    const [log, setLog] = useState([]);
    const [loading, setLoading] = useState({});
    const logRef = useRef([]);
    const addLog = (entry) => {
        logRef.current = [entry, ...logRef.current].slice(0, 30);
        setLog([...logRef.current]);
    };
    const refreshStats = async () => {
        const { data } = await client.get('/cache/stats');
        setStats(data);
    };
    useEffect(() => { refreshStats(); }, []);
    const query = async (id) => {
        const t0 = Date.now();
        try {
            const { data } = await client.get(`/cache/product/${id}`);
            const elapsed = data._elapsed_ms ?? (Date.now() - t0);
            const status = elapsed < 5 ? 'hit' : 'miss';
            addLog({ ts: new Date().toLocaleTimeString(), action: `查询商品 #${id}`, id, elapsed_ms: elapsed, status });
            await refreshStats();
        }
        catch (e) {
            addLog({ ts: new Date().toLocaleTimeString(), action: `查询商品 #${id} — ${e?.response?.data?.detail ?? '失败'}`, id, status: 'error' });
        }
    };
    const batchQuery = async () => {
        setLoading(l => ({ ...l, batch: true }));
        for (let i = 1; i <= 10; i++) {
            await query(i);
            await new Promise(r => setTimeout(r, 80));
        }
        setLoading(l => ({ ...l, batch: false }));
    };
    const triggerScenario = async (name, label) => {
        setLoading(l => ({ ...l, [name]: true }));
        try {
            const { data } = await client.post(`/cache/scenario/${name}`);
            addLog({ ts: new Date().toLocaleTimeString(), action: `触发 ${label}：${data.desc ?? ''}`, status: 'ok' });
            await refreshStats();
        }
        catch (e) {
            message.error(e?.response?.data?.detail ?? '操作失败');
        }
        finally {
            setLoading(l => ({ ...l, [name]: false }));
        }
    };
    const reset = async () => {
        await client.post('/cache/reset');
        logRef.current = [];
        setLog([]);
        await refreshStats();
        message.success('已重置');
    };
    const hitRate = parseFloat(stats.hit_rate) || 0;
    const hitColor = hitRate > 90 ? '#10b981' : hitRate > 70 ? '#f59e0b' : '#ef4444';
    return (_jsxs(Space, { direction: "vertical", size: "large", style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u6F14\u793A\u8BF4\u660E", description: "\u5148\u6279\u91CF\u67E5\u8BE2\u5546\u54C1\u9884\u70ED\u7F13\u5B58\uFF0C\u89C2\u5BDF\u547D\u4E2D\u7387\u4ECE 0 \u4E0A\u5347\u3002\u518D\u89E6\u53D1\u4E09\u79CD\u6545\u969C\u573A\u666F\uFF0C\u770B\u9632\u5FA1\u673A\u5236\u5982\u4F55\u751F\u6548\u3002" }), _jsxs(Row, { gutter: 16, children: [_jsx(Col, { span: 6, children: _jsxs(Card, { size: "small", style: { textAlign: 'center' }, children: [_jsx(Progress, { type: "circle", percent: hitRate, strokeColor: hitColor, size: 80 }), _jsx("div", { style: { marginTop: 8, fontWeight: 600, color: hitColor }, children: "\u7F13\u5B58\u547D\u4E2D\u7387" })] }) }), [
                        { label: '命中次数', val: stats.hit, color: '#10b981' },
                        { label: '未命中', val: stats.miss, color: '#f59e0b' },
                        { label: '降级兜底', val: stats.fallback, color: '#ef4444' },
                    ].map(s => (_jsx(Col, { span: 6, children: _jsx(Card, { size: "small", style: { textAlign: 'center' }, children: _jsx(Statistic, { title: s.label, value: s.val, valueStyle: { color: s.color } }) }) }, s.label)))] }), _jsx(Card, { size: "small", title: "\u64CD\u4F5C", children: _jsxs(Space, { wrap: true, children: [_jsx(Button, { type: "primary", loading: loading.batch, onClick: batchQuery, children: "\u6279\u91CF\u67E5\u8BE2 1-10 \u53F7\u5546\u54C1\uFF08\u9884\u70ED\u7F13\u5B58\uFF09" }), _jsx(Button, { onClick: () => query(Math.ceil(Math.random() * 20)), children: "\u968F\u673A\u67E5\u8BE2\u4E00\u4EF6\u5546\u54C1" }), _jsx(Button, { onClick: refreshStats, icon: _jsx(ReloadOutlined, {}), children: "\u5237\u65B0\u7EDF\u8BA1" }), _jsx(Button, { danger: true, onClick: reset, icon: _jsx(DeleteOutlined, {}), children: "\u91CD\u7F6E\u6240\u6709" })] }) }), _jsx(Row, { gutter: 16, children: [
                    { key: 'penetration', label: '缓存穿透', desc: '查不存在的商品（ID>900），触发空值缓存防御', color: '#ef4444' },
                    { key: 'breakdown', label: '缓存击穿', desc: '清掉热点 key + 并发重建，互斥锁保证只打一次 DB', color: '#f59e0b' },
                    { key: 'avalanche', label: '缓存雪崩', desc: '清空全部缓存，模拟大批 key 同时过期', color: '#8b5cf6' },
                ].map(s => (_jsx(Col, { span: 8, children: _jsxs(Card, { size: "small", style: { borderColor: s.color, borderWidth: 2 }, title: _jsx("span", { style: { color: s.color }, children: s.label }), children: [_jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: s.desc }), _jsx(Button, { block: true, style: { marginTop: 12, borderColor: s.color, color: s.color }, loading: loading[s.key], icon: _jsx(ThunderboltOutlined, {}), onClick: () => triggerScenario(s.key, s.label), children: "\u89E6\u53D1\u6F14\u793A" })] }) }, s.key))) }), _jsxs(Card, { size: "small", title: "\u8BF7\u6C42\u65E5\u5FD7\uFF08\u6700\u8FD1 30 \u6761\uFF09", children: [_jsx(Table, { size: "small", dataSource: log, rowKey: (_, i) => String(i), pagination: false, scroll: { y: 280 }, columns: [
                            { title: '时间', dataIndex: 'ts', width: 90 },
                            { title: '操作', dataIndex: 'action', ellipsis: true },
                            { title: '延迟', dataIndex: 'elapsed_ms', width: 80, render: v => v !== undefined ? `${v}ms` : '-' },
                            {
                                title: '结果', dataIndex: 'status', width: 80,
                                render: s => ({
                                    hit: _jsx(Tag, { color: "green", children: "\u547D\u4E2D" }),
                                    miss: _jsx(Tag, { color: "orange", children: "Miss" }),
                                    error: _jsx(Tag, { color: "red", children: "\u9519\u8BEF" }),
                                    ok: _jsx(Tag, { color: "blue", children: "OK" }),
                                }[s] ?? _jsx(Tag, { children: s }))
                            },
                        ] }), _jsx(Text, { type: "secondary", style: { fontSize: 11, marginTop: 8, display: 'block' }, children: "\uD83D\uDCA1 \u5EF6\u8FDF <5ms = \u7F13\u5B58\u547D\u4E2D\uFF1B>50ms = \u67E5\u4E86 DB" })] })] }));
}
export default function CachePage() {
    return _jsx(SceneShell, { title: "\u7F13\u5B58\u8BBE\u8BA1", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
