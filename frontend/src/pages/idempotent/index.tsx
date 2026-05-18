import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Badge, Button, Card, Col, Form, Input, InputNumber,
  Row, Space, Table, Tag, Timeline, Typography, message,
} from 'antd';
import {
  CheckCircleOutlined, KeyOutlined, ReloadOutlined,
  SafetyCertificateOutlined, SendOutlined, WarningOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface Order {
  order_id: string;
  product: string;
  quantity: number;
  amount: number;
  status: string;
  created_at: string;
  _idempotent_replay?: boolean;
}

interface LogEntry {
  id: number;
  ts: string;
  token: string;
  type: 'first' | 'replay' | 'error';
  detail: string;
}

let logSeq = 0;

function Demo() {
  const [token, setToken] = useState<string>('');
  const [tokenExpires, setTokenExpires] = useState<number>(0);
  const [orders, setOrders] = useState<Order[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [form] = Form.useForm();
  const countdownRef = useRef<number | null>(null);
  const [countdown, setCountdown] = useState(0);

  const addLog = (entry: Omit<LogEntry, 'id'>) =>
    setLogs(prev => [{ ...entry, id: ++logSeq }, ...prev].slice(0, 15));

  const fetchToken = async () => {
    const { data } = await client.get<{ token: string; expires_in: number }>('/idempotent/token');
    setToken(data.token);
    setTokenExpires(data.expires_in);
    setCountdown(data.expires_in);
    form.setFieldValue('idempotency_key', data.token);
    message.success('已获取新幂等 token（有效期 5 分钟）');
  };

  const fetchOrders = useCallback(async () => {
    const { data } = await client.get<{ orders: Order[] }>('/idempotent/orders');
    setOrders(data.orders);
  }, []);

  useEffect(() => { fetchOrders(); fetchToken(); }, []);

  // 倒计时
  useEffect(() => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    if (countdown <= 0) return;
    countdownRef.current = window.setInterval(() => {
      setCountdown(c => {
        if (c <= 1) { clearInterval(countdownRef.current!); return 0; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(countdownRef.current!);
  }, [tokenExpires]);

  const submitOrder = async (values: any) => {
    setSubmitting(true);
    const ts = new Date().toLocaleTimeString();
    try {
      const { data } = await client.post<Order & { _idempotent_replay: boolean }>('/idempotent/submit', values);
      const isReplay = data._idempotent_replay;
      addLog({
        ts,
        token: values.idempotency_key.slice(0, 8) + '…',
        type: isReplay ? 'replay' : 'first',
        detail: isReplay
          ? `幂等重放 → 直接返回订单 ${data.order_id}（未重复创建）`
          : `新订单已创建 → ${data.order_id}`,
      });
      if (isReplay) {
        message.info(`幂等重放：服务端检测到相同 token，直接返回已有订单 ${data.order_id}`);
      } else {
        message.success(`订单 ${data.order_id} 创建成功`);
      }
      fetchOrders();
    } catch (e: any) {
      const detail = e?.response?.data?.detail ?? '提交失败';
      addLog({ ts, token: values.idempotency_key.slice(0, 8) + '…', type: 'error', detail });
      message.error(detail);
    } finally {
      setSubmitting(false);
    }
  };

  const reset = async () => {
    await client.post('/idempotent/reset');
    setOrders([]); setLogs([]);
    fetchToken();
    message.success('已重置');
  };

  const logColor = { first: '#10b981', replay: '#4f46e5', error: '#ef4444' } as const;
  const logLabel = { first: '新建订单', replay: '幂等重放', error: '错误' } as const;

  const orderColumns = [
    { title: '订单号', dataIndex: 'order_id', render: (v: string) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: '商品', dataIndex: 'product' },
    { title: '数量', dataIndex: 'quantity', width: 60 },
    { title: '金额', dataIndex: 'amount', render: (v: number) => `¥${v}` },
    { title: '时间', dataIndex: 'created_at', render: (v: string) => v.slice(11, 19), width: 80 },
  ];

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={14}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert type="info" showIcon message="演示步骤"
            description={
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                <li>点「获取幂等 Token」—— 服务端颁发唯一 token（UUID4）</li>
                <li>填写表单，点「提交订单」—— 第一次创建成功</li>
                <li><b>不改 token</b>，再次点「提交」—— 服务端识别重放，直接返回第一次结果</li>
                <li>点「刷新 Token」获取新 token，再提交 —— 创建新订单</li>
              </ol>
            }
          />

          {/* Token 区 */}
          <Card size="small" title={<Space><KeyOutlined />幂等 Token</Space>}>
            <Space wrap>
              <Text code style={{ fontSize: 12 }}>{token || '（未获取）'}</Text>
              <Tag color={countdown > 60 ? 'green' : countdown > 0 ? 'orange' : 'red'}>
                {countdown > 0 ? `剩余 ${countdown}s` : '已过期'}
              </Tag>
              <Button size="small" icon={<ReloadOutlined />} onClick={fetchToken}>
                刷新 Token（新订单）
              </Button>
            </Space>
          </Card>

          {/* 表单 */}
          <Card size="small" title="提交订单">
            <Form form={form} layout="vertical" onFinish={submitOrder}>
              <Form.Item name="idempotency_key" label="幂等 Token" rules={[{ required: true }]} style={{ display: 'none' }}>
                <Input />
              </Form.Item>
              <Row gutter={12}>
                <Col span={12}>
                  <Form.Item name="product" label="商品名称" rules={[{ required: true, message: '请输入商品名称' }]}>
                    <Input placeholder="如：MacBook Pro 14" />
                  </Form.Item>
                </Col>
                <Col span={6}>
                  <Form.Item name="quantity" label="数量" rules={[{ required: true }]} initialValue={1}>
                    <InputNumber min={1} max={99} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col span={6}>
                  <Form.Item name="amount" label="金额（¥）" rules={[{ required: true }]} initialValue={9999}>
                    <InputNumber min={0.01} max={1000000} style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="email" label="邮箱" rules={[{ required: true }, { type: 'email', message: '邮箱格式不正确' }]} initialValue="test@example.com">
                    <Input placeholder="test@example.com" />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="phone" label="手机号" rules={[{ required: true }, { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确' }]} initialValue="13800138000">
                    <Input placeholder="13800138000" />
                  </Form.Item>
                </Col>
              </Row>
              <Space>
                <Button type="primary" htmlType="submit" loading={submitting} icon={<SendOutlined />}>
                  提交订单
                </Button>
                <Button danger onClick={reset} icon={<ReloadOutlined />}>重置</Button>
              </Space>
            </Form>
          </Card>

          {/* 订单列表 */}
          <Card size="small" title={`已创建订单（${orders.length} 条）`}>
            <Table size="small" dataSource={orders} columns={orderColumns} rowKey="order_id"
              pagination={false} locale={{ emptyText: '暂无订单' }} />
          </Card>
        </Space>
      </Col>

      <Col xs={24} lg={10}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Card size="small" title="操作日志">
            {logs.length === 0
              ? <Text type="secondary">提交表单后出现日志</Text>
              : (
                <Timeline items={logs.map(l => ({
                  key: l.id,
                  color: logColor[l.type],
                  dot: l.type === 'replay' ? <SafetyCertificateOutlined style={{ color: '#4f46e5' }} />
                    : l.type === 'error' ? <WarningOutlined style={{ color: '#ef4444' }} />
                    : <CheckCircleOutlined style={{ color: '#10b981' }} />,
                  children: (
                    <Space direction="vertical" size={2}>
                      <Space>
                        <Text type="secondary" style={{ fontSize: 11 }}>{l.ts}</Text>
                        <Tag color={logColor[l.type]}>{logLabel[l.type]}</Tag>
                      </Space>
                      <Text style={{ fontSize: 12 }}>token: {l.token}</Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>{l.detail}</Text>
                    </Space>
                  ),
                }))}
                />
              )
            }
          </Card>

          <Card size="small" title="核心实现">
            <Space direction="vertical" size={4}>
              {[
                ['SETNX 原子锁', 'SET idem:lock:{token} NX EX 60 — 防并发重复处理'],
                ['结果缓存', 'SET idem:result:{token} EX 300 — 重复提交直接返回'],
                ['Token 签发', 'GET /idempotent/token — 服务端颁发，防客户端伪造'],
                ['幂等 vs 重试', '幂等：相同参数结果相同；重试：失败后再试'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: 6, fontSize: 12 }}>
                  <Tag style={{ flexShrink: 0, fontSize: 11 }}>{k}</Tag>
                  <Text type="secondary">{v}</Text>
                </div>
              ))}
            </Space>
          </Card>
        </Space>
      </Col>
    </Row>
  );
}

export default function IdempotentPage() {
  return <SceneShell title="表单防重复提交（幂等性）" icon="🔐" demo={<Demo />} doc={doc} steps={steps} />;
}
