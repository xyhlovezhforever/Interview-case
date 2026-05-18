import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Badge, Button, Card, Col, InputNumber, Row, Select,
  Space, Statistic, Table, Tag, Typography, message,
} from 'antd';
import {
  ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined,
  ReloadOutlined, SendOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface Stats {
  stream_length: number;
  pending_ack: number;
  total_produced: number;
  total_consumed: number;
  total_failed: number;
  dlq_length: number;
  backlog: number;
}

interface MsgEntry {
  msg_id: string;
  type: string;
  priority: string;
  ts: string;
  payload: string;
}

const MSG_TYPES = [
  { value: 'flash_sale', label: '⚡ 秒杀订单', color: '#ef4444' },
  { value: 'normal_order', label: '📦 普通订单', color: '#4f46e5' },
  { value: 'refund', label: '↩️ 退款申请', color: '#f59e0b' },
  { value: 'stock_sync', label: '🔄 库存同步', color: '#10b981' },
];

function Demo() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [messages, setMessages] = useState<MsgEntry[]>([]);
  const [msgType, setMsgType] = useState('flash_sale');
  const [batchCount, setBatchCount] = useState(20);
  const [consumeCount, setConsumeCount] = useState(5);
  const [producing, setProducing] = useState(false);
  const [consuming, setConsuming] = useState(false);
  const [consumeLog, setConsumeLog] = useState<any[]>([]);

  const fetchStats = useCallback(async () => {
    try {
      const { data } = await client.get<Stats>('/mq/stats');
      setStats(data);
    } catch { /* ignore */ }
  }, []);

  const fetchMessages = useCallback(async () => {
    try {
      const { data } = await client.get<{ messages: MsgEntry[] }>('/mq/messages?count=20');
      setMessages(data.messages);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    fetchStats(); fetchMessages();
    const t = window.setInterval(() => { fetchStats(); fetchMessages(); }, 3000);
    return () => window.clearInterval(t);
  }, [fetchStats, fetchMessages]);

  const produce = async () => {
    setProducing(true);
    try {
      const { data } = await client.post('/mq/produce', { msg_type: msgType, payload: {} });
      message.success(`消息已入队：${data.msg_id}`);
      fetchStats(); fetchMessages();
    } finally {
      setProducing(false);
    }
  };

  const produceBatch = async () => {
    setProducing(true);
    try {
      const { data } = await client.post('/mq/produce-batch', { count: batchCount, msg_type: msgType });
      message.success(data.message);
      fetchStats(); fetchMessages();
    } finally {
      setProducing(false);
    }
  };

  const consume = async () => {
    setConsuming(true);
    try {
      const { data } = await client.get(`/mq/consume?count=${consumeCount}`);
      if (data.consumed === 0) {
        message.info('队列暂无消息');
      } else {
        message.success(`消费了 ${data.consumed} 条消息`);
        setConsumeLog(prev => [...data.messages, ...prev].slice(0, 30));
      }
      fetchStats(); fetchMessages();
    } finally {
      setConsuming(false);
    }
  };

  const reset = async () => {
    await client.post('/mq/reset');
    setConsumeLog([]);
    fetchStats(); fetchMessages();
    message.success('队列已清空');
  };

  const typeColor: Record<string, string> = Object.fromEntries(MSG_TYPES.map(t => [t.value, t.color]));

  const msgColumns = [
    { title: 'ID', dataIndex: 'msg_id', width: 160, render: (v: string) => <Text style={{ fontSize: 10 }} code>{v}</Text> },
    {
      title: '类型', dataIndex: 'type', width: 110,
      render: (t: string) => <Tag color={typeColor[t] || '#999'}>{t}</Tag>,
    },
    { title: '优先级', dataIndex: 'priority', width: 60, render: (v: string) => v === '2' ? <Tag color="red">高</Tag> : <Tag>普通</Tag> },
    {
      title: '时间', dataIndex: 'ts', width: 90,
      render: (v: string) => v ? new Date(parseInt(v)).toLocaleTimeString() : '-',
    },
  ];

  const backlogColor = (stats?.backlog ?? 0) > 50 ? '#ef4444' : (stats?.backlog ?? 0) > 10 ? '#f59e0b' : '#10b981';

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="演示步骤"
        description={
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>点「模拟洪峰」快速写入 20+ 条消息（生产者），队列积压增加</li>
            <li>点「消费」一批，积压减少，体验削峰填谷效果</li>
            <li>消费时约 10% 失败，消息留在 PEL 等重试</li>
            <li>观察「积压」数字变化，理解为什么需要消息队列</li>
          </ol>
        }
      />

      {/* 核心统计 */}
      <Row gutter={[12, 12]}>
        {[
          { title: '队列长度', value: stats?.stream_length ?? 0, color: '#4f46e5' },
          { title: '积压（待消费）', value: stats?.backlog ?? 0, color: backlogColor },
          { title: 'PEL（待确认）', value: stats?.pending_ack ?? 0, color: '#f59e0b' },
          { title: '总生产', value: stats?.total_produced ?? 0, color: '#0891b2' },
          { title: '总消费', value: stats?.total_consumed ?? 0, color: '#10b981' },
          { title: '失败', value: stats?.total_failed ?? 0, color: '#ef4444' },
        ].map(({ title, value, color }) => (
          <Col span={4} key={title}>
            <Card size="small" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 22, fontWeight: 700, color }}>{value.toLocaleString()}</div>
              <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>{title}</div>
            </Card>
          </Col>
        ))}
      </Row>

      <Row gutter={[16, 16]}>
        {/* 操作区 */}
        <Col xs={24} lg={12}>
          <Card size="small" title={<Space><ArrowUpOutlined style={{ color: '#4f46e5' }} />生产者（Producer）</Space>}>
            <Space wrap style={{ marginBottom: 8 }}>
              <Select value={msgType} onChange={setMsgType} style={{ width: 160 }}
                options={MSG_TYPES.map(t => ({ value: t.value, label: t.label }))} />
              <Button type="primary" icon={<SendOutlined />} loading={producing} onClick={produce}>
                发送 1 条
              </Button>
            </Space>
            <Space wrap>
              <InputNumber min={5} max={100} value={batchCount} onChange={v => v && setBatchCount(v)}
                style={{ width: 80 }} addonAfter="条" size="small" />
              <Button icon={<ThunderboltOutlined />} loading={producing} onClick={produceBatch}
                style={{ borderColor: '#ef4444', color: '#ef4444' }}>
                模拟洪峰（批量入队）
              </Button>
            </Space>
          </Card>

          <Card size="small" title={<Space><ArrowDownOutlined style={{ color: '#10b981' }} />消费者（Consumer）</Space>} style={{ marginTop: 12 }}>
            <Space wrap>
              <InputNumber min={1} max={20} value={consumeCount} onChange={v => v && setConsumeCount(v)}
                style={{ width: 70 }} addonAfter="条" size="small" />
              <Button type="primary" icon={<ArrowDownOutlined />} loading={consuming} onClick={consume}
                style={{ background: '#10b981', borderColor: '#10b981' }}>
                消费 {consumeCount} 条（XREADGROUP）
              </Button>
              <Button danger icon={<DeleteOutlined />} onClick={reset}>清空队列</Button>
            </Space>
            <div style={{ marginTop: 8, fontSize: 12, color: '#9ca3af' }}>
              💡 约 10% 概率消费失败，失败消息进入 PEL 等重试（模拟 ACK 机制）
            </div>
          </Card>

          {/* 消费日志 */}
          {consumeLog.length > 0 && (
            <Card size="small" title="消费日志（最近 30 条）" style={{ marginTop: 12 }}>
              <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                {consumeLog.map((log, i) => (
                  <div key={i} style={{ fontSize: 12, marginBottom: 3 }}>
                    <Tag color={log.status === 'processed' ? 'green' : 'red'} style={{ fontSize: 10 }}>
                      {log.status === 'processed' ? '✓' : '✗'}
                    </Tag>
                    <Text code style={{ fontSize: 10 }}>{log.msg_id}</Text>
                    <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>{log.type}</Text>
                    {log.note && <Text type="secondary" style={{ fontSize: 10, marginLeft: 4 }}>({log.note})</Text>}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </Col>

        {/* 队列内容预览 */}
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={<Space>队列最新消息 <Badge count={stats?.stream_length} overflowCount={999} /></Space>}
            extra={<Button size="small" icon={<ReloadOutlined />} onClick={() => { fetchStats(); fetchMessages(); }} />}
          >
            <Table size="small" dataSource={messages} columns={msgColumns} rowKey="msg_id"
              pagination={false} scroll={{ y: 360 }}
              locale={{ emptyText: '队列为空，点「发送」产生消息' }} />
          </Card>
        </Col>
      </Row>

      {/* 技术说明 */}
      <Card size="small" title="Redis Stream 核心命令">
        <Row gutter={16}>
          {[
            ['XADD stream * k v', '写入消息（* 表示自动生成 ID）'],
            ['XREADGROUP GROUP g c COUNT n STREAMS s >', '消费者组读取新消息'],
            ['XACK stream group id', '确认消息已处理（从 PEL 移除）'],
            ['XPENDING stream group', '查看未确认消息列表（PEL）'],
            ['XLEN stream', '队列长度'],
            ['XREVRANGE stream + - COUNT n', '倒序查看最新消息'],
          ].map(([cmd, desc]) => (
            <Col span={12} key={cmd} style={{ marginBottom: 8 }}>
              <Text code style={{ fontSize: 11, display: 'block' }}>{cmd}</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>{desc}</Text>
            </Col>
          ))}
        </Row>
      </Card>
    </Space>
  );
}

export default function MQPage() {
  return <SceneShell title="消息队列削峰（Redis Stream）" icon="📨" demo={<Demo />} doc={doc} steps={steps} />;
}
