import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { Tag } from 'antd';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
function useFitScale(designWidth, designHeight) {
    const [scale, setScale] = useState(1);
    useEffect(() => {
        const fit = () => {
            const w = window.innerWidth - 80;
            const h = window.innerHeight - 320;
            setScale(Math.min(w / designWidth, h / designHeight));
        };
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, [designWidth, designHeight]);
    return scale;
}
function StatCard({ title, value, suffix, color }) {
    return (_jsxs("div", { style: {
            background: 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0.02))',
            border: `1px solid ${color}40`,
            borderRadius: 8,
            padding: 16,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
        }, children: [_jsx("div", { style: { fontSize: 14, color: '#9ca3af', marginBottom: 8 }, children: title }), _jsxs("div", { style: { fontSize: 36, fontWeight: 700, color, fontFamily: '"DIN Alternate", monospace' }, children: [typeof value === 'number' ? value.toLocaleString() : value, suffix && _jsx("span", { style: { fontSize: 14, marginLeft: 4, color: '#9ca3af' }, children: suffix })] })] }));
}
function Demo() {
    const { accessToken } = useAuthStore();
    const [data, setData] = useState(null);
    const [tickCount, setTickCount] = useState(0);
    const seriesRef = useRef([]);
    const scale = useFitScale(1920, 900);
    useEffect(() => {
        if (!accessToken)
            return;
        const url = `/api/dashboard/stream?token=${encodeURIComponent(accessToken)}`;
        const es = new EventSource(url);
        es.onmessage = (e) => {
            try {
                const d = JSON.parse(e.data);
                setData(d);
                setTickCount((c) => c + 1);
                seriesRef.current = [...seriesRef.current, { ts: d.ts, orders: d.orders_per_min }].slice(-60);
            }
            catch {
                /* ignore */
            }
        };
        es.onerror = () => {
            // 浏览器会自动重连
        };
        return () => es.close();
    }, [accessToken]);
    const trendOption = useMemo(() => {
        const xs = seriesRef.current.map((p) => new Date(p.ts).toLocaleTimeString());
        const ys = seriesRef.current.map((p) => p.orders);
        return {
            animation: false,
            grid: { top: 30, left: 50, right: 16, bottom: 30 },
            xAxis: { type: 'category', data: xs, axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' } },
            yAxis: { type: 'value', axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#1e293b' } } },
            series: [{
                    type: 'line', smooth: true, data: ys, areaStyle: { color: 'rgba(99, 102, 241, 0.3)' }, lineStyle: { color: '#6366f1', width: 2 }, symbol: 'none',
                }],
        };
    }, [data]);
    const regionOption = useMemo(() => {
        if (!data)
            return {};
        return {
            animation: false,
            grid: { top: 20, left: 60, right: 16, bottom: 20 },
            xAxis: { type: 'value', axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#1e293b' } } },
            yAxis: { type: 'category', data: data.by_region.map((r) => r.name), axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' } },
            series: [{ type: 'bar', data: data.by_region.map((r) => r.value), itemStyle: { color: '#10b981', borderRadius: [0, 4, 4, 0] } }],
        };
    }, [data]);
    const topProductsOption = useMemo(() => {
        if (!data)
            return {};
        return {
            animation: false,
            grid: { top: 30, left: 40, right: 16, bottom: 40 },
            xAxis: { type: 'category', data: data.top_products.map((p) => p.name), axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8', rotate: 20 } },
            yAxis: { type: 'value', axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#1e293b' } } },
            series: [{ type: 'bar', data: data.top_products.map((p) => p.value), itemStyle: { color: '#f59e0b', borderRadius: [4, 4, 0, 0] } }],
        };
    }, [data]);
    const funnelOption = useMemo(() => {
        if (!data)
            return {};
        return {
            animation: false,
            series: [{
                    type: 'funnel',
                    left: '10%', right: '10%', top: 20, bottom: 20,
                    sort: 'descending',
                    gap: 2,
                    data: data.funnel,
                    label: { color: '#fff', fontSize: 12 },
                    itemStyle: { borderColor: '#0f172a', borderWidth: 1 },
                    color: ['#6366f1', '#3b82f6', '#06b6d4', '#10b981'],
                }],
        };
    }, [data]);
    const pieOption = useMemo(() => {
        if (!data)
            return {};
        return {
            animation: false,
            series: [{
                    type: 'pie',
                    radius: ['50%', '80%'],
                    data: data.by_region,
                    label: { color: '#94a3b8', fontSize: 11 },
                    itemStyle: { borderColor: '#0f172a', borderWidth: 2 },
                }],
            color: ['#6366f1', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#ef4444'],
        };
    }, [data]);
    return (_jsxs("div", { children: [_jsxs("div", { style: { marginBottom: 12, color: '#94a3b8' }, children: [_jsx(Tag, { color: "purple", children: "SSE" }), "\u5DF2\u63A5\u6536 ", _jsx("b", { children: tickCount }), " \u6B21\u63A8\u9001 \u00B7 \u4E0A\u6B21\u66F4\u65B0: ", data ? new Date(data.ts).toLocaleTimeString() : '-'] }), _jsxs("div", { style: {
                    width: 1920, height: 900,
                    background: 'linear-gradient(180deg, #0f172a 0%, #1e293b 100%)',
                    color: '#f1f5f9',
                    padding: 24,
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gridTemplateRows: '120px 1fr 1fr',
                    gap: 16,
                }, children: [_jsxs("div", { style: { gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }, children: [_jsx(StatCard, { title: "\u5B9E\u65F6\u8BA2\u5355 (\u5355/\u5206\u949F)", value: data?.orders_per_min ?? 0, color: "#6366f1" }), _jsx(StatCard, { title: "GMV (\u4E07\u5143)", value: data?.gmv ?? 0, suffix: "\u4E07", color: "#10b981" }), _jsx(StatCard, { title: "\u5728\u7EBF\u7528\u6237", value: data?.online_users ?? 0, color: "#f59e0b" }), _jsx(StatCard, { title: "\u8F6C\u5316\u7387", value: data?.conversion_rate ?? 0, suffix: "%", color: "#ef4444" })] }), _jsxs("div", { style: { gridColumn: '1 / 3', background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }, children: [_jsx("div", { style: { marginBottom: 8, fontSize: 14 }, children: "\u5B9E\u65F6\u8BA2\u5355\u8D8B\u52BF(\u6ED1\u52A8\u7A97\u53E3 60s)" }), _jsx(ReactECharts, { option: trendOption, notMerge: false, lazyUpdate: true, style: { height: 'calc(100% - 28px)' } })] }), _jsxs("div", { style: { background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }, children: [_jsx("div", { style: { marginBottom: 8, fontSize: 14 }, children: "\u5730\u533A\u8BA2\u5355\u5206\u5E03" }), _jsx(ReactECharts, { option: regionOption, notMerge: false, lazyUpdate: true, style: { height: 'calc(100% - 28px)' } })] }), _jsxs("div", { style: { background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }, children: [_jsx("div", { style: { marginBottom: 8, fontSize: 14 }, children: "\u5730\u533A\u5360\u6BD4" }), _jsx(ReactECharts, { option: pieOption, notMerge: false, lazyUpdate: true, style: { height: 'calc(100% - 28px)' } })] }), _jsxs("div", { style: { gridColumn: '1 / 3', background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }, children: [_jsx("div", { style: { marginBottom: 8, fontSize: 14 }, children: "TOP \u5546\u54C1\u9500\u91CF" }), _jsx(ReactECharts, { option: topProductsOption, notMerge: false, lazyUpdate: true, style: { height: 'calc(100% - 28px)' } })] }), _jsxs("div", { style: { gridColumn: '3 / 5', background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }, children: [_jsx("div", { style: { marginBottom: 8, fontSize: 14 }, children: "\u8F6C\u5316\u6F0F\u6597" }), _jsx(ReactECharts, { option: funnelOption, notMerge: false, lazyUpdate: true, style: { height: 'calc(100% - 28px)' } })] })] })] }));
}
export default function DashboardPage() {
    return _jsx(SceneShell, { title: "\u6570\u636E\u5927\u5C4F", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
