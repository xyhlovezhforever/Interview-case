import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Badge, Button, Card, Col, InputNumber, Progress,
  Row, Select, Space, Statistic, Table, Tag, Timeline, Typography, message,
} from 'antd';
import {
  LockOutlined, ReloadOutlined, ThunderboltOutlined, UnlockOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface LockStatus {
  locked: boolean;
  holder: string | null;
  ttl_remain: number;
  key: string;
}

interface SimResult {
  worker: string;
  status: 'success' | 'failed';
  wait_ms: number;
  work_ms: number;
  total_ms: number;
  reason?: string;
}

interface SimResponse {
  total_workers: number;
  success_count: number;
  failed_count: number;
  results: SimResult[];
  conclusion: string;
}

function Demo() {
  const [status, setStatus] = useState<LockStatus | null>(null);
  const [myLockVal, setMyLockVal] = useState('');
  const [ttl, setTtl] = useState(15);
  const [workers, setWorkers] = useState(6);
  const [workMs, setWorkMs] = useState(1500);
  const [simResult, setSimResult] = useState<SimResponse | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [acquiring, setAcquiring] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const timerRef = useRef<number | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const { data } = await client.get<LockStatus>('/distlock/status');
      setStatus(data);
      if (data.locked && myLockVal && data.holder === myLockVal) {
        setCountdown(data.ttl_remain);
      } else if (!data.locked) {
        setCountdown(0);
      }
    } catch { /* ignore */ }
  }, [myLockVal]);

  useEffect(() => {
    fetchStatus();
    const interval = window.setInterval(fetchStatus, 1000);
    return () => window.clearInterval(interval);
  }, [fetchStatus]);

  // 倒计时
  useEffect(() => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (countdown > 0) {
      timerRef.current = window.setInterval(() => {
        setCountdown(c => Math.max(0, c - 1));
      }, 1000);
    }
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
  }, [countdown]);

  const acquire = async () => {
    setAcquiring(true);
    try {
      const { data } = await client.post('/distlock/acquire', { ttl, client_id: '' });
      if (data.success) {
        setMyLockVal(data.lock_value);
        setCountdown(data.ttl);
        message.success(`加锁成功！lock_value: ${data.lock_value}`);
      } else {
        message.warning(data.message);
      }
      fetchStatus();
    } finally {
      setAcquiring(false);
    }
  };

  const release = async () => {
    if (!myLockVal) { message.warning('你还没有持有锁'); return; }
    setReleasing(true);
    try {
      const { data } = await client.post(`/distlock/release?lock_value=${encodeURIComponent(myLockVal)}`);
      if (data.success) {
        setMyLockVal('');
        setCountdown(0);
        message.success('锁已释放');
      } else {
        message.error(data.message);
      }
      fetchStatus();
    } finally {
      setReleasing(false);
    }
  };

  const renew = async () => {
    if (!myLockVal) return;
    const { data } = await client.post(`/distlock/renew?lock_value=${encodeURIComponent(myLockVal)}&extra_ttl=10`);
    if (data.success) {
      setCountdown(data.new_ttl);
      message.success(data.message);
    } else {
      message.error(data.message);
    }
  };

  const reset = async () => {
    await client.post('/distlock/reset');
    setMyLockVal(''); setCountdown(0);
    fetchStatus(); message.success('锁已清除');
  };

  const simulate = async () => {
    setSimulating(true);
    setSimResult(null);
    try {
      const { data } = await client.post<SimResponse>('/distlock/simulate', {
        workers, ttl: 3, work_ms: workMs,
      });
      setSimResult(data);
    } finally {
      setSimulating(false);
    }
  };

  const isMine = myLockVal && status?.holder === myLockVal;
  const ttlPercent = status?.locked && ttl > 0 ? Math.round((countdown / ttl) * 100) : 0;

  const simColumns = [
    { title: 'Worker', dataIndex: 'worker', width: 100 },
    {
      title: '结果', dataIndex: 'status', width: 80,
      render: (s: string) => s === 'success'
        ? <Tag color="green" icon={<LockOutlined />}>抢锁成功</Tag>
        : <Tag color="red" icon={<UnlockOutlined />}>抢锁失败</Tag>,
    },
    { title: '等待ms', dataIndex: 'wait_ms', width: 80 },
    { title: '业务ms', dataIndex: 'work_ms', width: 80 },
    { title: '总耗时ms', dataIndex: 'total_ms', width: 90 },
    { title: '说明', dataIndex: 'reason', ellipsis: true, render: (v: string) => v || '—' },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="演示步骤"
        description={
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>点「加锁」获取分布式锁，观察 TTL 倒计时（Set NX EX）</li>
            <li>TTL 到期前点「续期」，模拟看门狗延长锁持有时间</li>
            <li>点「模拟并发抢锁」，看 N 个 Worker 同时抢锁只有 1 个成功</li>
            <li>点「释放」，Lua 原子释放（只有持有者才能释放）</li>
          </ol>
        }
      />

      <Row gutter={[16, 16]}>
        {/* 锁状态 */}
        <Col xs={24} lg={12}>
          <Card size="small" title={
            <Space>
              {status?.locked ? <LockOutlined style={{ color: '#ef4444' }} /> : <UnlockOutlined style={{ color: '#10b981' }} />}
              分布式锁状态
              <Badge status={status?.locked ? 'error' : 'success'} text={status?.locked ? '已加锁' : '空闲'} />
            </Space>
          } extra={<Button size="small" icon={<ReloadOutlined />} onClick={fetchStatus}>刷新</Button>}>
            {status?.locked ? (
              <Space direction="vertical" style={{ width: '100%' }}>
                <div style={{ fontSize: 12 }}>
                  <Text type="secondary">持有者：</Text>
                  <Text code>{status.holder}</Text>
                  {isMine && <Tag color="green" style={{ marginLeft: 8 }}>我持有</Tag>}
                </div>
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>剩余 TTL：</Text>
                  <Text strong style={{ color: countdown < 5 ? '#ef4444' : '#10b981' }}>
                    {status.ttl_remain}s
                  </Text>
                </div>
                <Progress percent={ttlPercent} strokeColor={countdown < 5 ? '#ef4444' : '#10b981'} size="small" />
              </Space>
            ) : (
              <Text type="secondary">锁空闲，可以加锁</Text>
            )}
          </Card>

          <Card size="small" title="手动操作" style={{ marginTop: 12 }}>
            <Space wrap>
              <Space>
                <Text style={{ fontSize: 12 }}>TTL:</Text>
                <InputNumber min={5} max={60} value={ttl} onChange={v => v && setTtl(v)} style={{ width: 70 }} addonAfter="s" size="small" />
              </Space>
              <Button type="primary" icon={<LockOutlined />} loading={acquiring}
                disabled={!!status?.locked} onClick={acquire}>
                加锁（NX EX）
              </Button>
              <Button icon={<UnlockOutlined />} loading={releasing}
                disabled={!isMine} onClick={release}>
                Lua 释放
              </Button>
              <Button onClick={renew} disabled={!isMine}>
                看门狗续期(+10s)
              </Button>
              <Button danger onClick={reset}>强制清锁</Button>
            </Space>
            {myLockVal && (
              <div style={{ marginTop: 8, fontSize: 12 }}>
                <Text type="secondary">我的 lock_value：</Text>
                <Text code copyable>{myLockVal}</Text>
              </div>
            )}
          </Card>

          <Card size="small" title="技术要点" style={{ marginTop: 12 }}>
            <Space direction="vertical" size={4}>
              {[
                ['SET NX EX', '原子加锁，保证同一时刻只有一个客户端成功'],
                ['唯一 value', '锁值含 uuid，防止 A 误删 B 的锁（释放时先 GET 验证）'],
                ['Lua 释放', 'GET + DEL 非原子，Lua 保证"验证+删除"原子性'],
                ['TTL 防死锁', '持有者宕机后锁自动过期，不会永久阻塞'],
                ['看门狗', '业务耗时 > TTL 时定期续期，防锁提前释放'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: 6, fontSize: 12 }}>
                  <Tag style={{ flexShrink: 0 }}>{k}</Tag>
                  <Text type="secondary">{v}</Text>
                </div>
              ))}
            </Space>
          </Card>
        </Col>

        {/* 并发模拟 */}
        <Col xs={24} lg={12}>
          <Card size="small" title="并发抢锁模拟">
            <Space wrap style={{ marginBottom: 12 }}>
              <Space>
                <Text style={{ fontSize: 12 }}>Worker 数：</Text>
                <InputNumber min={2} max={10} value={workers} onChange={v => v && setWorkers(v)} style={{ width: 60 }} size="small" />
              </Space>
              <Space>
                <Text style={{ fontSize: 12 }}>业务耗时：</Text>
                <InputNumber min={500} max={5000} value={workMs} step={500} onChange={v => v && setWorkMs(v)} style={{ width: 80 }} addonAfter="ms" size="small" />
              </Space>
              <Button type="primary" icon={<ThunderboltOutlined />}
                loading={simulating} onClick={simulate}>
                模拟 {workers} 个并发抢锁
              </Button>
            </Space>

            {simResult && (
              <Space direction="vertical" style={{ width: '100%' }}>
                <Row gutter={12}>
                  <Col span={8}><Statistic title="总 Worker" value={simResult.total_workers} /></Col>
                  <Col span={8}><Statistic title="抢锁成功" value={simResult.success_count} valueStyle={{ color: '#10b981' }} /></Col>
                  <Col span={8}><Statistic title="抢锁失败" value={simResult.failed_count} valueStyle={{ color: '#ef4444' }} /></Col>
                </Row>
                <Alert type={simResult.success_count === 1 ? 'success' : 'warning'}
                  message={simResult.conclusion} showIcon style={{ fontSize: 12 }} />
                <Table size="small" dataSource={simResult.results} columns={simColumns}
                  rowKey="worker" pagination={false}
                  rowClassName={r => r.status === 'success' ? 'ant-table-row-selected' : ''} />
              </Space>
            )}
          </Card>
        </Col>
      </Row>
    </Space>
  );
}

export default function DistLockPage() {
  return <SceneShell title="分布式锁" icon="🔒" demo={<Demo />} doc={doc} steps={steps} />;
}
