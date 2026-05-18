import { useEffect, useRef, useState } from 'react';
import {
  Alert, Badge, Button, Card, Col, Progress, Row,
  Select, Space, Statistic, Tag, Typography, message,
} from 'antd';
import { DeleteOutlined, EyeOutlined, ReloadOutlined, ThunderboltOutlined, UserOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

const PAGES = ['/home', '/product', '/cart', '/checkout', '/about', '/blog', '/search'];

interface Stats {
  uv_today: number;
  pv_total: number;
  pv_1h: number;
  pv_5m: number;
  page_pvs: Record<string, number>;
  uv_note: string;
}

function Demo() {
  const { accessToken } = useAuthStore();
  const [stats, setStats] = useState<Stats | null>(null);
  const [connected, setConnected] = useState(false);
  const [selectedPage, setSelectedPage] = useState('/home');
  const [tracking, setTracking] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const [tickCount, setTickCount] = useState(0);

  useEffect(() => {
    if (!accessToken) return;
    const url = `/api/uvcount/realtime/stream?token=${encodeURIComponent(accessToken)}`;
    const es = new EventSource(url);
    esRef.current = es;

    es.onopen = () => setConnected(true);
    es.onmessage = (e) => {
      try {
        const data: Stats & { tick: number } = JSON.parse(e.data);
        setStats(data);
        setTickCount(data.tick);
      } catch { /* ignore */ }
    };
    es.onerror = () => setConnected(false);

    return () => { es.close(); esRef.current = null; };
  }, [accessToken]);

  const trackVisit = async () => {
    setTracking(true);
    try {
      await client.post(`/uvcount/track?page=${encodeURIComponent(selectedPage)}`);
      message.success(`已记录访问 ${selectedPage}`);
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '记录失败');
    } finally {
      setTracking(false);
    }
  };

  const reset = async () => {
    await client.post('/uvcount/reset');
    message.success('已重置统计数据');
  };

  const maxPagePv = stats ? Math.max(...Object.values(stats.page_pvs), 1) : 1;

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon
        message="SSE 每 2 秒自动模拟 2~5 次随机访问并推送统计。也可手动点击「记录访问」触发自己的 UV。"
      />

      {/* 连接状态 + 手动触发 */}
      <Card size="small" title={
        <Space>
          <Badge status={connected ? 'success' : 'error'} />
          实时统计
          <Tag color={connected ? 'green' : 'red'}>{connected ? '已连接（每2s推送）' : '未连接'}</Tag>
          {connected && <Tag color="blue">第 {tickCount} 帧</Tag>}
        </Space>
      }
        extra={<Button size="small" danger icon={<DeleteOutlined />} onClick={reset}>重置</Button>}
      >
        <Space wrap>
          <Select value={selectedPage} onChange={setSelectedPage} style={{ width: 140 }}
            options={PAGES.map(p => ({ value: p, label: p }))} />
          <Button type="primary" icon={<EyeOutlined />} loading={tracking} onClick={trackVisit}>
            记录我的访问
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            💡 当前用户 UV 计入 HyperLogLog（相同用户多次访问只算 1 UV）
          </Text>
        </Space>
      </Card>

      {/* 核心指标 */}
      <Row gutter={[12, 12]}>
        {[
          { title: '今日 UV', value: stats?.uv_today ?? 0, icon: <UserOutlined />, color: '#4f46e5', note: 'HyperLogLog 估算（误差 ±0.81%）' },
          { title: '总 PV', value: stats?.pv_total ?? 0, icon: <EyeOutlined />, color: '#0891b2', note: 'Redis INCR 精确计数' },
          { title: '近 1 小时 PV', value: stats?.pv_1h ?? 0, icon: <ReloadOutlined />, color: '#059669', note: 'ZSet 滑动窗口，实时统计' },
          { title: '近 5 分钟 PV', value: stats?.pv_5m ?? 0, icon: <ThunderboltOutlined />, color: '#dc2626', note: 'ZSet 滑动窗口，5min 内' },
        ].map(({ title, value, icon, color, note }) => (
          <Col span={6} key={title}>
            <Card size="small" style={{ textAlign: 'center', borderTop: `3px solid ${color}` }}>
              <div style={{ fontSize: 28, color, fontWeight: 700 }}>{value.toLocaleString()}</div>
              <div style={{ fontSize: 12, color: '#374151', marginTop: 2 }}>{title}</div>
              <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>{note}</div>
            </Card>
          </Col>
        ))}
      </Row>

      {/* 各页面 PV 排行 */}
      {stats && Object.keys(stats.page_pvs).length > 0 && (
        <Card size="small" title="各页面 PV 排行（Redis HASH HINCRBY）">
          <Space direction="vertical" style={{ width: '100%' }} size={6}>
            {Object.entries(stats.page_pvs)
              .sort(([, a], [, b]) => b - a)
              .map(([page, pv], idx) => (
                <div key={page} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Tag style={{ width: 28, textAlign: 'center', flexShrink: 0 }}>{idx + 1}</Tag>
                  <Text style={{ width: 100, fontSize: 12, flexShrink: 0 }}>{page}</Text>
                  <Progress
                    percent={Math.round(pv / maxPagePv * 100)}
                    showInfo={false}
                    size="small"
                    strokeColor="#4f46e5"
                    style={{ flex: 1, margin: 0 }}
                  />
                  <Text strong style={{ width: 50, textAlign: 'right', fontSize: 13 }}>{pv}</Text>
                </div>
              ))
            }
          </Space>
        </Card>
      )}

      {/* 技术说明 */}
      <Card size="small" title="技术实现说明">
        <Row gutter={16}>
          {[
            ['HyperLogLog', 'PFADD / PFCOUNT，12KB 固定内存，统计任意大规模 UV，误差 ±0.81%'],
            ['精确 PV', 'Redis INCR，O(1) 原子递增，单机每秒数百万次'],
            ['滑动窗口', 'ZSet score=时间戳(ms)，ZCOUNT 统计任意窗口，ZREMRANGEBYSCORE 清理旧数据'],
            ['页面统计', 'HASH HINCRBY，O(1) 更新，HGETALL 获取全部页面 PV'],
          ].map(([k, v]) => (
            <Col span={12} key={k} style={{ marginBottom: 8 }}>
              <Tag style={{ marginBottom: 4 }}>{k}</Tag>
              <br /><Text type="secondary" style={{ fontSize: 12 }}>{v}</Text>
            </Col>
          ))}
        </Row>
      </Card>
    </Space>
  );
}

export default function UVCountPage() {
  return <SceneShell title="实时 UV/PV 统计" icon="📈" demo={<Demo />} doc={doc} steps={steps} />;
}
