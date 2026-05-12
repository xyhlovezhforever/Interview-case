import { useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { Card, Tag } from 'antd';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

interface Tick {
  ts: string;
  orders_per_min: number;
  gmv: number;
  online_users: number;
  conversion_rate: number;
  by_region: { name: string; value: number }[];
  top_products: { name: string; value: number }[];
  funnel: { name: string; value: number }[];
  trend: { ts: string; value: number }[];
}

function useFitScale(designWidth: number, designHeight: number) {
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

function StatCard({ title, value, suffix, color }: { title: string; value: number | string; suffix?: string; color: string }) {
  return (
    <div style={{
      background: 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0.02))',
      border: `1px solid ${color}40`,
      borderRadius: 8,
      padding: 16,
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
    }}>
      <div style={{ fontSize: 14, color: '#9ca3af', marginBottom: 8 }}>{title}</div>
      <div style={{ fontSize: 36, fontWeight: 700, color, fontFamily: '"DIN Alternate", monospace' }}>
        {typeof value === 'number' ? value.toLocaleString() : value}
        {suffix && <span style={{ fontSize: 14, marginLeft: 4, color: '#9ca3af' }}>{suffix}</span>}
      </div>
    </div>
  );
}

function Demo() {
  const { accessToken } = useAuthStore();
  const [data, setData] = useState<Tick | null>(null);
  const [tickCount, setTickCount] = useState(0);
  const seriesRef = useRef<{ ts: string; orders: number }[]>([]);
  const scale = useFitScale(1920, 900);

  useEffect(() => {
    if (!accessToken) return;
    const url = `/api/dashboard/stream?token=${encodeURIComponent(accessToken)}`;
    const es = new EventSource(url);
    es.onmessage = (e) => {
      try {
        const d: Tick = JSON.parse(e.data);
        setData(d);
        setTickCount((c) => c + 1);
        seriesRef.current = [...seriesRef.current, { ts: d.ts, orders: d.orders_per_min }].slice(-60);
      } catch {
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
    if (!data) return {};
    return {
      animation: false,
      grid: { top: 20, left: 60, right: 16, bottom: 20 },
      xAxis: { type: 'value', axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#1e293b' } } },
      yAxis: { type: 'category', data: data.by_region.map((r) => r.name), axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' } },
      series: [{ type: 'bar', data: data.by_region.map((r) => r.value), itemStyle: { color: '#10b981', borderRadius: [0, 4, 4, 0] } }],
    };
  }, [data]);

  const topProductsOption = useMemo(() => {
    if (!data) return {};
    return {
      animation: false,
      grid: { top: 30, left: 40, right: 16, bottom: 40 },
      xAxis: { type: 'category', data: data.top_products.map((p) => p.name), axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8', rotate: 20 } },
      yAxis: { type: 'value', axisLine: { lineStyle: { color: '#475569' } }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#1e293b' } } },
      series: [{ type: 'bar', data: data.top_products.map((p) => p.value), itemStyle: { color: '#f59e0b', borderRadius: [4, 4, 0, 0] } }],
    };
  }, [data]);

  const funnelOption = useMemo(() => {
    if (!data) return {};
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
    if (!data) return {};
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

  return (
    <div>
      <div style={{ marginBottom: 12, color: '#94a3b8' }}>
        <Tag color="purple">SSE</Tag>
        已接收 <b>{tickCount}</b> 次推送 · 上次更新: {data ? new Date(data.ts).toLocaleTimeString() : '-'}
      </div>
      <div style={{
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
      }}>
        <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
          <StatCard title="实时订单 (单/分钟)" value={data?.orders_per_min ?? 0} color="#6366f1" />
          <StatCard title="GMV (万元)" value={data?.gmv ?? 0} suffix="万" color="#10b981" />
          <StatCard title="在线用户" value={data?.online_users ?? 0} color="#f59e0b" />
          <StatCard title="转化率" value={data?.conversion_rate ?? 0} suffix="%" color="#ef4444" />
        </div>

        <div style={{ gridColumn: '1 / 3', background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 14 }}>实时订单趋势(滑动窗口 60s)</div>
          <ReactECharts option={trendOption} notMerge={false} lazyUpdate style={{ height: 'calc(100% - 28px)' }} />
        </div>
        <div style={{ background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 14 }}>地区订单分布</div>
          <ReactECharts option={regionOption} notMerge={false} lazyUpdate style={{ height: 'calc(100% - 28px)' }} />
        </div>
        <div style={{ background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 14 }}>地区占比</div>
          <ReactECharts option={pieOption} notMerge={false} lazyUpdate style={{ height: 'calc(100% - 28px)' }} />
        </div>

        <div style={{ gridColumn: '1 / 3', background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 14 }}>TOP 商品销量</div>
          <ReactECharts option={topProductsOption} notMerge={false} lazyUpdate style={{ height: 'calc(100% - 28px)' }} />
        </div>
        <div style={{ gridColumn: '3 / 5', background: '#0f172a', borderRadius: 8, border: '1px solid #334155', padding: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 14 }}>转化漏斗</div>
          <ReactECharts option={funnelOption} notMerge={false} lazyUpdate style={{ height: 'calc(100% - 28px)' }} />
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return <SceneShell title="数据大屏" demo={<Demo />} doc={doc} steps={steps} />;
}
