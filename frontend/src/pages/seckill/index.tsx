import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Form,
  InputNumber,
  Progress,
  Row,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { FireOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { seckillApi, type Activity, type Order } from '@/api/seckill';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

function statusOf(act: Activity): { text: string; color: string; running: boolean } {
  const now = Date.now();
  const s = new Date(act.start_at).getTime();
  const e = new Date(act.end_at).getTime();
  if (now < s) return { text: '未开始', color: 'default', running: false };
  if (now >= e) return { text: '已结束', color: 'red', running: false };
  if (act.remaining <= 0) return { text: '售罄', color: 'orange', running: false };
  return { text: '抢购中', color: 'green', running: true };
}

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const target = new Date(to).getTime();
  const left = Math.max(0, Math.floor((target - now) / 1000));
  const m = Math.floor(left / 60).toString().padStart(2, '0');
  const s = (left % 60).toString().padStart(2, '0');
  return (
    <span>
      {m}:{s}
    </span>
  );
}

function Demo() {
  const { user } = useAuthStore();
  const isAdmin = user?.roles.includes('admin');
  const [activities, setActivities] = useState<Activity[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [pending, setPending] = useState<Record<number, boolean>>({});
  const [warmupLoading, setWarmupLoading] = useState(false);
  const timerRef = useRef<number | null>(null);

  const refresh = async () => {
    try {
      const acts = await seckillApi.activities();
      setActivities(acts);
      const myOrders = await seckillApi.myOrders();
      setOrders(myOrders);
    } catch {
      /* 忽略,可能是首次进入还没数据 */
    }
  };

  useEffect(() => {
    refresh();
    timerRef.current = window.setInterval(refresh, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  const grab = async (act: Activity) => {
    if (pending[act.id]) return;
    setPending((p) => ({ ...p, [act.id]: true }));
    try {
      const r = await seckillApi.join(act.id);
      message.success(`✅ ${r.message},订单号 ${r.order_no.slice(0, 8)}…`);
      refresh();
    } catch (e: any) {
      const body = e?.response?.data?.detail;
      const text = typeof body === 'string' ? body : body?.message ?? '抢购失败';
      message.error(`❌ ${text}`);
    } finally {
      setTimeout(() => setPending((p) => ({ ...p, [act.id]: false })), 500);
    }
  };

  const onWarmup = async (vals: { stock: number; duration_seconds: number; start_in_seconds: number }) => {
    setWarmupLoading(true);
    try {
      await seckillApi.warmup({ ...vals, name: 'iPhone 16 Pro 限时秒杀' });
      message.success('活动已发布,库存已写入 Redis');
      refresh();
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '预热失败');
    } finally {
      setWarmupLoading(false);
    }
  };

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        message="演示步骤"
        description={
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>用 admin 账号预热一个活动(库存填 3 看效果)</li>
            <li>开两个无痕窗口,一个登 user / 一个登 admin,同时点抢</li>
            <li>观察:不超卖、不重复、剩余库存实时刷新</li>
          </ol>
        }
      />

      {isAdmin && (
        <Card title="🔥 管理员预热活动" size="small">
          <Form
            layout="inline"
            initialValues={{ stock: 3, duration_seconds: 60, start_in_seconds: 0 }}
            onFinish={onWarmup}
          >
            <Form.Item name="stock" label="库存">
              <InputNumber min={1} max={1000} />
            </Form.Item>
            <Form.Item name="start_in_seconds" label="N 秒后开始">
              <InputNumber min={0} max={3600} />
            </Form.Item>
            <Form.Item name="duration_seconds" label="持续(秒)">
              <InputNumber min={10} max={3600} />
            </Form.Item>
            <Form.Item>
              <Button type="primary" htmlType="submit" loading={warmupLoading} icon={<FireOutlined />}>
                发布活动
              </Button>
            </Form.Item>
          </Form>
          <Text type="secondary" style={{ fontSize: 12 }}>
            等价 cURL: <code>POST /api/seckill/admin/warmup</code> · 后端会把库存写入 Redis 并存活动元信息
          </Text>
        </Card>
      )}

      <Card
        title={
          <Space>
            <ThunderboltOutlined style={{ color: '#ef4444' }} /> 进行中的秒杀
          </Space>
        }
        extra={
          <Button icon={<ReloadOutlined />} size="small" onClick={refresh}>
            刷新
          </Button>
        }
      >
        {activities.length === 0 ? (
          <Empty description="还没有活动,点上方按钮发布一个" />
        ) : (
          <Row gutter={[16, 16]}>
            {activities.map((a) => {
              const st = statusOf(a);
              const progress = a.total_stock > 0 ? Math.round(((a.total_stock - a.remaining) / a.total_stock) * 100) : 0;
              return (
                <Col key={a.id} xs={24} sm={12} md={8}>
                  <Card
                    size="small"
                    style={{ background: st.running ? '#fff7ed' : '#fafafa' }}
                    title={
                      <Space>
                        <Badge status={st.running ? 'processing' : 'default'} />
                        {a.name}
                      </Space>
                    }
                    extra={<Tag color={st.color}>{st.text}</Tag>}
                  >
                    <Statistic
                      title="¥"
                      value={(a.price_cents / 100).toFixed(2)}
                      precision={2}
                      valueStyle={{ color: '#ef4444', fontSize: 20 }}
                    />
                    <div style={{ marginTop: 8 }}>
                      <Text type="secondary">
                        剩余:<b style={{ color: a.remaining > 0 ? '#10b981' : '#ef4444' }}>{a.remaining}</b> / {a.total_stock}
                      </Text>
                      <Progress percent={progress} size="small" status={a.remaining === 0 ? 'exception' : 'active'} />
                    </div>
                    <div style={{ marginTop: 8, fontSize: 12, color: '#6b7280' }}>
                      {Date.now() < new Date(a.start_at).getTime() ? (
                        <span>
                          开始倒计时: <Countdown to={a.start_at} />
                        </span>
                      ) : Date.now() < new Date(a.end_at).getTime() ? (
                        <span>
                          结束倒计时: <Countdown to={a.end_at} />
                        </span>
                      ) : (
                        <span>活动已结束</span>
                      )}
                    </div>
                    <Button
                      type="primary"
                      danger
                      block
                      style={{ marginTop: 12 }}
                      disabled={!st.running}
                      loading={pending[a.id]}
                      onClick={() => grab(a)}
                    >
                      {st.running ? '立即抢购' : st.text}
                    </Button>
                  </Card>
                </Col>
              );
            })}
          </Row>
        )}
      </Card>

      <Card title="📦 我的订单" size="small">
        <Table
          size="small"
          rowKey="id"
          dataSource={orders}
          pagination={{ pageSize: 5 }}
          locale={{ emptyText: '还没有订单' }}
          columns={[
            { title: '订单号', dataIndex: 'order_no', key: 'order_no', render: (v) => <code>{v.slice(0, 16)}…</code> },
            { title: '商品 ID', dataIndex: 'product_id', key: 'product_id' },
            { title: '状态', dataIndex: 'status', key: 'status', render: (s) => <Tag color="blue">{s}</Tag> },
            { title: '创建时间', dataIndex: 'created_at', key: 'created_at' },
          ]}
        />
      </Card>
    </Space>
  );
}

export default function SeckillPage() {
  return <SceneShell title="限时秒杀" demo={<Demo />} doc={doc} steps={steps} />;
}
