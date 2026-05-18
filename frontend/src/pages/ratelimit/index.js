import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Col, Divider, Row, Select, Space, Statistic, Tag, Timeline, Tooltip, Typography, message, } from 'antd';
import { CheckCircleOutlined, CloseCircleOutlined, DeleteOutlined, ExclamationCircleOutlined, SendOutlined, SyncOutlined, } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text, Paragraph } = Typography;
// ─── Algo display metadata ───────────────────────────────────────────────────
const ALGO_META = {
    fixed_window: {
        label: '固定窗口',
        color: '#4f46e5',
        description: '将时间切成固定长度的窗口，每窗口独立计数，窗口结束后重置',
    },
    sliding_window: {
        label: '滑动窗口',
        color: '#0891b2',
        description: '以当前时间为终点，往前取固定长度的窗口，平滑统计请求数',
    },
    token_bucket: {
        label: '令牌桶',
        color: '#059669',
        description: '桶以固定速率注入令牌，每次请求消耗一个令牌，允许一定程度的突发',
    },
};
// ─── Helpers ─────────────────────────────────────────────────────────────────
function colorForRemaining(remaining, limit) {
    const ratio = remaining / limit;
    if (ratio > 0.4)
        return '#10b981'; // green
    if (ratio > 0)
        return '#f59e0b'; // orange
    return '#ef4444'; // red
}
function statusText(remaining, limit) {
    const ratio = remaining / limit;
    if (ratio > 0.4)
        return '正常';
    if (ratio > 0)
        return '接近上限';
    return '已限流';
}
function badgeStatus(remaining, limit) {
    const ratio = remaining / limit;
    if (ratio > 0.4)
        return 'success';
    if (ratio > 0)
        return 'warning';
    return 'error';
}
// ─── Status Card ─────────────────────────────────────────────────────────────
function AlgoCard({ status, algo }) {
    const meta = ALGO_META[algo];
    if (!status) {
        return (_jsx(Card, { size: "small", loading: true, style: { borderTop: `3px solid ${meta.color}` }, children: _jsx("div", { style: { height: 80 } }) }));
    }
    const c = colorForRemaining(status.remaining, status.limit);
    return (_jsxs(Card, { size: "small", style: { borderTop: `3px solid ${meta.color}` }, title: _jsxs(Space, { children: [_jsx(Badge, { status: badgeStatus(status.remaining, status.limit) }), _jsx(Text, { strong: true, children: meta.label }), _jsx(Tag, { color: c, style: { marginLeft: 4 }, children: statusText(status.remaining, status.limit) })] }), children: [_jsxs(Row, { gutter: 16, children: [_jsx(Col, { span: 8, children: _jsx(Statistic, { title: "\u914D\u989D\u4E0A\u9650", value: status.limit, valueStyle: { fontSize: 20 } }) }), _jsx(Col, { span: 8, children: _jsx(Statistic, { title: "\u5269\u4F59\u6B21\u6570", value: status.remaining, valueStyle: { fontSize: 20, color: c } }) }), _jsx(Col, { span: 8, children: _jsx(Statistic, { title: "\u91CD\u7F6E(\u79D2)", value: status.reset_in, valueStyle: { fontSize: 20 }, suffix: "s" }) })] }), _jsx(Text, { type: "secondary", style: { fontSize: 12, display: 'block', marginTop: 8 }, children: meta.description })] }));
}
// ─── Log item color ───────────────────────────────────────────────────────────
function logColor(ok, status) {
    if (ok)
        return '#10b981';
    if (status === 429)
        return '#ef4444';
    return '#f59e0b';
}
// ─── Main Demo ────────────────────────────────────────────────────────────────
let logIdSeq = 0;
function Demo() {
    const [allStatus, setAllStatus] = useState(null);
    const [selectedAlgo, setSelectedAlgo] = useState('fixed_window');
    const [logs, setLogs] = useState([]);
    const [sending, setSending] = useState(false);
    const [burstLoading, setBurstLoading] = useState(false);
    const [resetLoading, setResetLoading] = useState(false);
    const pollRef = useRef(null);
    // ── Poll status ────────────────────────────────────────────────────────────
    const fetchStatus = useCallback(async () => {
        try {
            const { data } = await client.get('/ratelimit/status');
            setAllStatus(data);
        }
        catch {
            // silent
        }
    }, []);
    useEffect(() => {
        fetchStatus();
        pollRef.current = window.setInterval(fetchStatus, 2000);
        return () => {
            if (pollRef.current)
                window.clearInterval(pollRef.current);
        };
    }, [fetchStatus]);
    // ── Append log ─────────────────────────────────────────────────────────────
    const appendLog = (entry) => {
        setLogs((prev) => {
            const next = [{ ...entry, id: ++logIdSeq }, ...prev];
            return next.slice(0, 20);
        });
    };
    // ── Single probe ──────────────────────────────────────────────────────────
    const sendProbe = async (algo = selectedAlgo) => {
        setSending(true);
        const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        try {
            const { data, headers } = await client.get('/ratelimit/probe', {
                params: { algorithm: algo },
            });
            const remaining = parseInt(headers['x-ratelimit-remaining'] ?? data?.remaining ?? '0', 10);
            appendLog({ time, algorithm: algo, status: 200, remaining, retryAfter: null, ok: true });
            fetchStatus();
        }
        catch (err) {
            const resp = err?.response;
            const status = resp?.status ?? 0;
            const retryAfter = parseInt(resp?.headers?.['retry-after'] ?? '0', 10) || null;
            const remaining = parseInt(resp?.headers?.['x-ratelimit-remaining'] ?? '0', 10);
            appendLog({ time, algorithm: algo, status, remaining, retryAfter, ok: false });
            if (status === 429) {
                message.warning(`[${ALGO_META[algo].label}] 触发限流 429，retry-after: ${retryAfter ?? '?'}s`);
            }
            else {
                message.error(`请求失败 ${status}`);
            }
            fetchStatus();
        }
        finally {
            setSending(false);
        }
    };
    // ── Burst 连发 ────────────────────────────────────────────────────────────
    const sendBurst = async () => {
        setBurstLoading(true);
        const algo = selectedAlgo;
        // 顺序发送 15 个请求，能触发 429
        for (let i = 0; i < 15; i++) {
            await sendProbe(algo);
            await new Promise((r) => setTimeout(r, 80));
        }
        setBurstLoading(false);
    };
    // ── Reset ────────────────────────────────────────────────────────────────
    const resetAll = async () => {
        setResetLoading(true);
        try {
            await client.post('/ratelimit/reset');
            message.success('限流计数已重置');
            fetchStatus();
        }
        catch {
            message.error('重置失败');
        }
        finally {
            setResetLoading(false);
        }
    };
    // ── Render ────────────────────────────────────────────────────────────────
    return (_jsxs(Row, { gutter: [16, 16], children: [_jsx(Col, { xs: 24, lg: 17, children: _jsxs(Space, { direction: "vertical", size: "middle", style: { width: '100%' }, children: [_jsx(Alert, { type: "info", showIcon: true, message: "\u6F14\u793A\u6B65\u9AA4", description: _jsxs("ol", { style: { margin: 0, paddingLeft: 20 }, children: [_jsx("li", { children: "\u9009\u62E9\u7B97\u6CD5\uFF0C\u70B9\u300C\u53D1\u9001\u8BF7\u6C42\u300D\u89C2\u5BDF remaining \u9012\u51CF" }), _jsx("li", { children: "\u70B9\u300C\u8FDE\u53D1 15 \u6B21\u300D\u89E6\u53D1 429\uFF0C\u770B\u54EA\u79CD\u7B97\u6CD5\u5148\u89E6\u53D1" }), _jsx("li", { children: "\u5BF9\u6BD4\u4E09\u79CD\u7B97\u6CD5\u7684 reset_in \u5DEE\u5F02\uFF08\u4EE4\u724C\u6876\u6700\u5FEB\u6062\u590D\uFF09" }), _jsx("li", { children: "\u70B9\u300C\u91CD\u7F6E\u8BA1\u6570\u300D\u91CD\u65B0\u4F53\u9A8C" })] }) }), _jsx(Row, { gutter: [12, 12], children: ['fixed_window', 'sliding_window', 'token_bucket'].map((algo) => (_jsx(Col, { xs: 24, sm: 8, children: _jsx(AlgoCard, { algo: algo, status: allStatus ? allStatus[algo] : null }) }, algo))) }), _jsxs(Card, { title: "\u64CD\u4F5C\u533A", size: "small", extra: _jsx(Button, { size: "small", icon: _jsx(DeleteOutlined, {}), loading: resetLoading, onClick: resetAll, children: "\u91CD\u7F6E\u8BA1\u6570" }), children: [_jsxs(Space, { wrap: true, children: [_jsx(Select, { value: selectedAlgo, onChange: setSelectedAlgo, style: { width: 160 }, options: [
                                                { value: 'fixed_window', label: '固定窗口' },
                                                { value: 'sliding_window', label: '滑动窗口' },
                                                { value: 'token_bucket', label: '令牌桶' },
                                            ] }), _jsx(Button, { type: "primary", icon: _jsx(SendOutlined, {}), loading: sending, onClick: () => sendProbe(), children: "\u53D1\u9001\u8BF7\u6C42" }), _jsx(Tooltip, { title: "\u987A\u5E8F\u53D1\u9001 15 \u4E2A\u8BF7\u6C42\uFF0C\u9884\u671F\u89E6\u53D1 429", children: _jsx(Button, { danger: true, icon: _jsx(SyncOutlined, {}), loading: burstLoading, onClick: sendBurst, children: "\u8FDE\u53D1 15 \u6B21\uFF08\u89E6\u53D1\u9650\u6D41\uFF09" }) })] }), _jsxs(Paragraph, { style: { marginTop: 12, marginBottom: 0 }, children: [_jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: "\u7B49\u4EF7 cURL\uFF1A" }), _jsx("br", {}), _jsxs("code", { style: { fontSize: 12 }, children: ["GET /api/ratelimit/probe?algorithm=", selectedAlgo] })] })] }), _jsx(Card, { title: _jsxs(Space, { children: ["\u8BF7\u6C42\u5386\u53F2", _jsxs(Tag, { children: [logs.length, " \u6761"] })] }), size: "small", extra: _jsx(Button, { size: "small", onClick: () => setLogs([]), children: "\u6E05\u7A7A" }), children: logs.length === 0 ? (_jsx(Text, { type: "secondary", children: "\u6682\u65E0\u8BB0\u5F55\uFF0C\u70B9\u300C\u53D1\u9001\u8BF7\u6C42\u300D\u5F00\u59CB" })) : (_jsx("div", { style: { maxHeight: 360, overflowY: 'auto' }, children: _jsx(Timeline, { items: logs.map((l) => ({
                                        key: l.id,
                                        dot: l.ok ? (_jsx(CheckCircleOutlined, { style: { color: '#10b981' } })) : l.status === 429 ? (_jsx(CloseCircleOutlined, { style: { color: '#ef4444' } })) : (_jsx(ExclamationCircleOutlined, { style: { color: '#f59e0b' } })),
                                        children: (_jsxs(Space, { size: 6, wrap: true, children: [_jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: l.time }), _jsx(Tag, { color: ALGO_META[l.algorithm].color, children: ALGO_META[l.algorithm].label }), _jsx(Tag, { color: logColor(l.ok, l.status), children: l.status }), l.ok ? (_jsxs(Text, { style: { fontSize: 12 }, children: ["remaining: ", _jsx("b", { children: l.remaining })] })) : l.status === 429 ? (_jsxs(Text, { type: "danger", style: { fontSize: 12 }, children: ["\u9650\u6D41\uFF01retry-after: ", l.retryAfter ?? '?', "s"] })) : (_jsx(Text, { type: "warning", style: { fontSize: 12 }, children: "\u8BF7\u6C42\u9519\u8BEF" }))] })),
                                    })) }) })) })] }) }), _jsx(Col, { xs: 24, lg: 7, children: _jsx(Space, { direction: "vertical", size: "middle", style: { width: '100%' }, children: ['fixed_window', 'sliding_window', 'token_bucket'].map((algo) => {
                        const meta = ALGO_META[algo];
                        return (_jsxs(Card, { size: "small", style: { borderLeft: `4px solid ${meta.color}` }, title: _jsx(Text, { strong: true, style: { color: meta.color }, children: meta.label }), children: [algo === 'fixed_window' && (_jsxs(_Fragment, { children: [_jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 8 }, children: [_jsx("b", { children: "\u539F\u7406\uFF1A" }), "\u5C06\u65F6\u95F4\u8F74\u5207\u6210\u7B49\u957F\u7A97\u53E3\uFF08\u5982 60s\uFF09\uFF0C\u6BCF\u4E2A\u7A97\u53E3\u5185\u72EC\u7ACB\u8BA1\u6570\uFF0C\u5230\u7A97\u53E3\u8FB9\u754C\u540E\u8BA1\u6570\u6E05\u96F6\u3002"] }), _jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 8 }, children: [_jsx("b", { children: "\u4F18\u70B9\uFF1A" }), "\u5B9E\u73B0\u6700\u7B80\u5355\uFF0CO(1) \u590D\u6742\u5EA6\uFF0CRedis \u4E00\u4E2A INCR + EXPIRE \u641E\u5B9A\u3002"] }), _jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 0 }, children: [_jsx("b", { children: "\u7F3A\u70B9\uFF1A" }), "\u7A97\u53E3\u8FB9\u754C\u7A81\u523A\u2014\u2014\u524D\u540E\u5404\u534A\u4E2A\u7A97\u53E3\u65F6\u95F4\u5185\uFF0C\u6700\u591A\u53EF\u901A\u8FC7 2\u00D7 limit \u7684\u8BF7\u6C42\u3002"] })] })), algo === 'sliding_window' && (_jsxs(_Fragment, { children: [_jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 8 }, children: [_jsx("b", { children: "\u539F\u7406\uFF1A" }), "\u4EE5\u8BF7\u6C42\u5230\u8FBE\u65F6\u95F4\u4E3A\u53F3\u7AEF\u70B9\uFF0C\u52A8\u6001\u7EDF\u8BA1\u8FC7\u53BB N \u79D2\u5185\u7684\u8BF7\u6C42\u6570\uFF0CRedis Sorted Set \u5B9E\u73B0\u3002"] }), _jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 8 }, children: [_jsx("b", { children: "\u4F18\u70B9\uFF1A" }), "\u65E0\u8FB9\u754C\u7A81\u523A\uFF0C\u9650\u6D41\u66F4\u7CBE\u51C6\uFF0C\u4EFB\u610F\u65F6\u523B\u7A97\u53E3\u5185\u8BF7\u6C42\u6570 \u2264 limit\u3002"] }), _jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 0 }, children: [_jsx("b", { children: "\u7F3A\u70B9\uFF1A" }), "\u6BCF\u6B21\u8BF7\u6C42\u9700 ZADD + ZREMRANGEBYSCORE + ZCARD\uFF0C\u6BD4\u56FA\u5B9A\u7A97\u53E3\u591A 2~3 \u4E2A\u547D\u4EE4\uFF1B\u5386\u53F2\u6570\u636E\u5360\u5185\u5B58\u3002"] })] })), algo === 'token_bucket' && (_jsxs(_Fragment, { children: [_jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 8 }, children: [_jsx("b", { children: "\u539F\u7406\uFF1A" }), "\u6876\u5BB9\u91CF\u4E0A\u9650\u4E3A burst\uFF0C\u4EE5\u56FA\u5B9A\u901F\u7387 rate/s \u6CE8\u5165\u4EE4\u724C\uFF0C\u6BCF\u6B21\u8BF7\u6C42\u6D88\u8017 1 \u4E2A\u4EE4\u724C\uFF0C\u6876\u7A7A\u5219\u62D2\u7EDD\u3002"] }), _jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 8 }, children: [_jsx("b", { children: "\u4F18\u70B9\uFF1A" }), "\u5141\u8BB8\u77ED\u65F6\u7A81\u53D1\uFF08\u6876\u6EE1\u65F6\uFF09\uFF0C\u540C\u65F6\u957F\u671F\u9650\u5236\u5E73\u5747\u901F\u7387\uFF0C\u4F53\u9A8C\u53CB\u597D\u3002"] }), _jsxs(Paragraph, { style: { fontSize: 13, marginBottom: 0 }, children: [_jsx("b", { children: "\u7F3A\u70B9\uFF1A" }), "\u9700\u5728 Redis \u4E2D\u6301\u4E45\u5316\u300Clast_refill_time + tokens\u300D\u4E24\u4E2A\u5B57\u6BB5\uFF0C\u903B\u8F91\u7A0D\u590D\u6742\uFF1B\u65F6\u949F\u6F02\u79FB\u9700\u6CE8\u610F\u3002"] })] })), _jsx(Divider, { style: { margin: '8px 0' } }), _jsxs(Text, { type: "secondary", style: { fontSize: 12 }, children: ["\u9002\u7528\uFF1A", algo === 'fixed_window' && '低流量、对精度要求不高的内部接口', algo === 'sliding_window' && '对公平性要求高的用户级 API 限流', algo === 'token_bucket' && 'API Gateway、有突发需求的 B 端接口'] })] }, algo));
                    }) }) })] }));
}
export default function RateLimitPage() {
    return (_jsx(SceneShell, { title: "\u63A5\u53E3\u9650\u6D41", icon: "\uD83D\uDEA6", demo: _jsx(Demo, {}), doc: doc, steps: steps }));
}
