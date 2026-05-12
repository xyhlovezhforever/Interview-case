import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Progress, Row, Space, Statistic, Table, Tag, Typography, message } from 'antd';
import { DeleteOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface Stats { hit: number; miss: number; fallback: number; total: number; hit_rate: string }
interface ProductResult { id: number; name: string; price: number; _elapsed_ms: number; _from?: string }
interface LogEntry { ts: string; action: string; id?: number; elapsed_ms?: number; status: 'hit' | 'miss' | 'error' | 'ok' }

function Demo() {
  const [stats, setStats] = useState<Stats>({ hit: 0, miss: 0, fallback: 0, total: 0, hit_rate: '0%' });
  const [log, setLog] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const logRef = useRef<LogEntry[]>([]);

  const addLog = (entry: LogEntry) => {
    logRef.current = [entry, ...logRef.current].slice(0, 30);
    setLog([...logRef.current]);
  };

  const refreshStats = async () => {
    const { data } = await client.get<Stats>('/cache/stats');
    setStats(data);
  };

  useEffect(() => { refreshStats(); }, []);

  const query = async (id: number) => {
    const t0 = Date.now();
    try {
      const { data } = await client.get<ProductResult>(`/cache/product/${id}`);
      const elapsed = data._elapsed_ms ?? (Date.now() - t0);
      const status = elapsed < 5 ? 'hit' : 'miss';
      addLog({ ts: new Date().toLocaleTimeString(), action: `查询商品 #${id}`, id, elapsed_ms: elapsed, status });
      await refreshStats();
    } catch (e: any) {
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

  const triggerScenario = async (name: string, label: string) => {
    setLoading(l => ({ ...l, [name]: true }));
    try {
      const { data } = await client.post(`/cache/scenario/${name}`);
      addLog({ ts: new Date().toLocaleTimeString(), action: `触发 ${label}：${data.desc ?? ''}`, status: 'ok' });
      await refreshStats();
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '操作失败');
    } finally {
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

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="演示说明"
        description="先批量查询商品预热缓存，观察命中率从 0 上升。再触发三种故障场景，看防御机制如何生效。" />

      {/* 命中率仪表 */}
      <Row gutter={16}>
        <Col span={6}>
          <Card size="small" style={{ textAlign: 'center' }}>
            <Progress type="circle" percent={hitRate} strokeColor={hitColor} size={80} />
            <div style={{ marginTop: 8, fontWeight: 600, color: hitColor }}>缓存命中率</div>
          </Card>
        </Col>
        {[
          { label: '命中次数', val: stats.hit, color: '#10b981' },
          { label: '未命中', val: stats.miss, color: '#f59e0b' },
          { label: '降级兜底', val: stats.fallback, color: '#ef4444' },
        ].map(s => (
          <Col span={6} key={s.label}>
            <Card size="small" style={{ textAlign: 'center' }}>
              <Statistic title={s.label} value={s.val} valueStyle={{ color: s.color }} />
            </Card>
          </Col>
        ))}
      </Row>

      {/* 操作区 */}
      <Card size="small" title="操作">
        <Space wrap>
          <Button type="primary" loading={loading.batch} onClick={batchQuery}>
            批量查询 1-10 号商品（预热缓存）
          </Button>
          <Button onClick={() => query(Math.ceil(Math.random() * 20))}>
            随机查询一件商品
          </Button>
          <Button onClick={refreshStats} icon={<ReloadOutlined />}>刷新统计</Button>
          <Button danger onClick={reset} icon={<DeleteOutlined />}>重置所有</Button>
        </Space>
      </Card>

      {/* 故障场景 */}
      <Row gutter={16}>
        {[
          { key: 'penetration', label: '缓存穿透', desc: '查不存在的商品（ID>900），触发空值缓存防御', color: '#ef4444' },
          { key: 'breakdown', label: '缓存击穿', desc: '清掉热点 key + 并发重建，互斥锁保证只打一次 DB', color: '#f59e0b' },
          { key: 'avalanche', label: '缓存雪崩', desc: '清空全部缓存，模拟大批 key 同时过期', color: '#8b5cf6' },
        ].map(s => (
          <Col span={8} key={s.key}>
            <Card size="small" style={{ borderColor: s.color, borderWidth: 2 }}
              title={<span style={{ color: s.color }}>{s.label}</span>}>
              <Text type="secondary" style={{ fontSize: 12 }}>{s.desc}</Text>
              <Button
                block style={{ marginTop: 12, borderColor: s.color, color: s.color }}
                loading={loading[s.key]}
                icon={<ThunderboltOutlined />}
                onClick={() => triggerScenario(s.key, s.label)}
              >
                触发演示
              </Button>
            </Card>
          </Col>
        ))}
      </Row>

      {/* 请求日志 */}
      <Card size="small" title="请求日志（最近 30 条）">
        <Table
          size="small"
          dataSource={log}
          rowKey={(_, i) => String(i)}
          pagination={false}
          scroll={{ y: 280 }}
          columns={[
            { title: '时间', dataIndex: 'ts', width: 90 },
            { title: '操作', dataIndex: 'action', ellipsis: true },
            { title: '延迟', dataIndex: 'elapsed_ms', width: 80, render: v => v !== undefined ? `${v}ms` : '-' },
            {
              title: '结果', dataIndex: 'status', width: 80,
              render: s => ({
                hit: <Tag color="green">命中</Tag>,
                miss: <Tag color="orange">Miss</Tag>,
                error: <Tag color="red">错误</Tag>,
                ok: <Tag color="blue">OK</Tag>,
              }[s as string] ?? <Tag>{s}</Tag>)
            },
          ]}
        />
        <Text type="secondary" style={{ fontSize: 11, marginTop: 8, display: 'block' }}>
          💡 延迟 &lt;5ms = 缓存命中；&gt;50ms = 查了 DB
        </Text>
      </Card>
    </Space>
  );
}

export default function CachePage() {
  return <SceneShell title="缓存设计" demo={<Demo />} doc={doc} steps={steps} />;
}
