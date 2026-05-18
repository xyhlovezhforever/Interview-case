import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Progress,
  Row,
  Select,
  Space,
  Statistic,
  Tag,
  Timeline,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  CloseCircleOutlined,
  DeleteOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SendOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

// ─── Types ────────────────────────────────────────────────────────────────────

type TaskStatus = 'pending' | 'running' | 'success' | 'failed' | 'cancelled';
type TaskType = 'data_export' | 'send_email' | 'image_process' | 'report_gen';

interface Task {
  id: string;
  task_type: TaskType;
  status: TaskStatus;
  progress: number;
  current_step: string;
  result: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  user_id: number;
}

// ─── Display metadata ─────────────────────────────────────────────────────────

const TASK_META: Record<TaskType, { label: string; color: string; icon: string; duration: string }> = {
  data_export:    { label: '数据导出',   color: '#4f46e5', icon: '📤', duration: '约 12s' },
  send_email:     { label: '批量邮件',   color: '#0891b2', icon: '📧', duration: '约 8s' },
  image_process:  { label: '图片处理',   color: '#059669', icon: '🖼', duration: '约 10s' },
  report_gen:     { label: '报表生成',   color: '#d97706', icon: '📊', duration: '约 18s' },
};

const STATUS_META: Record<TaskStatus, { label: string; color: string; badge: 'success' | 'processing' | 'error' | 'warning' | 'default' }> = {
  pending:    { label: '等待中', color: '#9ca3af', badge: 'default' },
  running:    { label: '执行中', color: '#3b82f6', badge: 'processing' },
  success:    { label: '成功',   color: '#10b981', badge: 'success' },
  failed:     { label: '失败',   color: '#ef4444', badge: 'error' },
  cancelled:  { label: '已取消', color: '#9ca3af', badge: 'default' },
};

// ─── 单任务卡片 ───────────────────────────────────────────────────────────────

function TaskCard({ task, onCancel }: { task: Task; onCancel: (id: string) => void }) {
  const meta = TASK_META[task.task_type];
  const statusMeta = STATUS_META[task.status];
  const isActive = task.status === 'pending' || task.status === 'running';

  return (
    <Card
      size="small"
      style={{
        borderLeft: `4px solid ${meta.color}`,
        marginBottom: 8,
      }}
      styles={{ body: { padding: '10px 14px' } }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <span style={{ fontSize: 20 }}>{meta.icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text strong style={{ fontSize: 13, color: meta.color }}>{meta.label}</Text>
            <Text type="secondary" style={{ fontSize: 11 }}>#{task.id}</Text>
            <Badge status={statusMeta.badge} text={
              <Text style={{ fontSize: 11, color: statusMeta.color }}>{statusMeta.label}</Text>
            } />
          </div>

          {task.status === 'running' && (
            <div style={{ marginTop: 6 }}>
              <Progress
                percent={task.progress}
                size="small"
                status="active"
                strokeColor={{ from: meta.color, to: '#10b981' }}
              />
              <Text type="secondary" style={{ fontSize: 11 }}>
                当前步骤：{task.current_step}
              </Text>
            </div>
          )}

          {task.status === 'success' && task.result && (
            <div style={{ marginTop: 4 }}>
              <Tag color="green">✓ {task.result}</Tag>
            </div>
          )}

          {task.status === 'failed' && task.error && (
            <div style={{ marginTop: 4 }}>
              <Tag color="red">✗ {task.error}</Tag>
            </div>
          )}

          {task.status === 'pending' && (
            <div style={{ marginTop: 4 }}>
              <Tag color="default">排队中，预计 {meta.duration}</Tag>
            </div>
          )}

          <div style={{ marginTop: 4, fontSize: 11, color: '#9ca3af' }}>
            创建 {new Date(task.created_at + 'Z').toLocaleTimeString()}
            {task.started_at && ` · 开始 ${new Date(task.started_at + 'Z').toLocaleTimeString()}`}
            {task.finished_at && ` · 完成 ${new Date(task.finished_at + 'Z').toLocaleTimeString()}`}
          </div>
        </div>

        {isActive && (
          <Tooltip title="取消任务">
            <Button
              size="small"
              type="text"
              danger
              icon={<CloseCircleOutlined />}
              onClick={() => onCancel(task.id)}
            />
          </Tooltip>
        )}
      </div>
    </Card>
  );
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

function Demo() {
  const { accessToken } = useAuthStore();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedType, setSelectedType] = useState<TaskType>('data_export');
  const [submitting, setSubmitting] = useState(false);
  const [connected, setConnected] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  // 统计
  const stats = {
    total: tasks.length,
    pending: tasks.filter(t => t.status === 'pending').length,
    running: tasks.filter(t => t.status === 'running').length,
    success: tasks.filter(t => t.status === 'success').length,
    failed: tasks.filter(t => t.status === 'failed').length,
  };

  // SSE 订阅
  useEffect(() => {
    if (!accessToken) return;
    const url = `/api/taskqueue/stream?token=${encodeURIComponent(accessToken)}`;
    const es = new EventSource(url);
    esRef.current = es;

    es.onopen = () => setConnected(true);
    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.event === 'snapshot') {
          setTasks(msg.tasks || []);
        } else if (msg.event === 'task_created') {
          setTasks(prev => [msg.task, ...prev].slice(0, 30));
        } else if (msg.event === 'task_update') {
          setTasks(prev => prev.map(t => t.id === msg.task.id ? msg.task : t));
        } else if (msg.event === 'reset') {
          setTasks([]);
        }
      } catch { /* ignore */ }
    };
    es.onerror = () => setConnected(false);

    return () => { es.close(); esRef.current = null; };
  }, [accessToken]);

  const submitTask = async () => {
    setSubmitting(true);
    try {
      const { data } = await client.post('/taskqueue/submit', { task_type: selectedType, params: {} });
      message.success(`任务 ${data.task_id} 已提交`);
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelTask = async (id: string) => {
    try {
      await client.post(`/taskqueue/cancel/${id}`);
      message.info(`任务 ${id} 已取消`);
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '取消失败');
    }
  };

  const submitBatch = async () => {
    const types: TaskType[] = ['data_export', 'send_email', 'image_process', 'report_gen'];
    for (const t of types) {
      await client.post('/taskqueue/submit', { task_type: t, params: {} });
      await new Promise(r => setTimeout(r, 200));
    }
    message.success('已提交 4 个不同类型的任务');
  };

  const reset = async () => {
    await client.post('/taskqueue/reset');
    message.success('已清空所有任务');
  };

  return (
    <Row gutter={[16, 16]}>
      {/* ─ 左主列 ─ */}
      <Col xs={24} lg={16}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            message="演示步骤"
            description={
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                <li>选择任务类型，点「提交任务」（或「一键提交 4 个」）</li>
                <li>观察 SSE 实时推送：pending → running → success/failed</li>
                <li>任务执行中可以点取消，状态变为 cancelled</li>
                <li>10% 概率随机失败（演示错误处理）</li>
              </ol>
            }
          />

          {/* 统计 */}
          <Row gutter={12}>
            {[
              { label: '总任务', value: stats.total, color: '#4f46e5' },
              { label: '等待中', value: stats.pending, color: '#9ca3af' },
              { label: '执行中', value: stats.running, color: '#3b82f6' },
              { label: '成功', value: stats.success, color: '#10b981' },
              { label: '失败', value: stats.failed, color: '#ef4444' },
            ].map(s => (
              <Col span={4} key={s.label}>
                <Card size="small" style={{ textAlign: 'center' }}>
                  <Statistic title={s.label} value={s.value} valueStyle={{ color: s.color, fontSize: 18 }} />
                </Card>
              </Col>
            ))}
          </Row>

          {/* 操作区 */}
          <Card
            size="small"
            title={
              <Space>
                <PlayCircleOutlined />
                操作区
                <Badge
                  status={connected ? 'success' : 'error'}
                  text={<Text style={{ fontSize: 11 }}>{connected ? 'SSE 已连接' : 'SSE 断开'}</Text>}
                />
              </Space>
            }
            extra={
              <Button size="small" danger icon={<DeleteOutlined />} onClick={reset}>清空</Button>
            }
          >
            <Space wrap>
              <Select<TaskType>
                value={selectedType}
                onChange={setSelectedType}
                style={{ width: 160 }}
                options={Object.entries(TASK_META).map(([k, v]) => ({
                  value: k,
                  label: `${v.icon} ${v.label}（${v.duration}）`,
                }))}
              />
              <Button
                type="primary"
                icon={<SendOutlined />}
                loading={submitting}
                onClick={submitTask}
              >
                提交任务
              </Button>
              <Button icon={<PlusOutlined />} onClick={submitBatch}>
                一键提交 4 个（演示并发）
              </Button>
            </Space>
          </Card>

          {/* 任务列表 */}
          <Card size="small" title={`任务列表（${tasks.length} 条）`}>
            {tasks.length === 0 ? (
              <Empty description="暂无任务，点上方按钮提交" />
            ) : (
              tasks.map(t => <TaskCard key={t.id} task={t} onCancel={cancelTask} />)
            )}
          </Card>
        </Space>
      </Col>

      {/* ─ 右侧原理卡片 ─ */}
      <Col xs={24} lg={8}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Card size="small" title="任务状态机">
            <Timeline
              items={[
                { dot: <Badge status="default" />, children: <Text>pending — 任务入队，等待 worker 领取</Text> },
                { dot: <Badge status="processing" />, children: <Text>running — worker 开始执行，分步上报进度</Text> },
                { dot: <Badge status="success" />, children: <Text>success — 所有步骤完成，结果存储</Text> },
                { dot: <Badge status="error" />, children: <Text>failed — 某步骤异常（本演示 10% 概率）</Text> },
                { dot: <Badge status="default" />, children: <Text>cancelled — 用户主动取消</Text> },
              ]}
            />
          </Card>

          <Card size="small" title="技术对比">
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              {[
                ['本 Demo', 'asyncio.create_task（进程内协程）'],
                ['Celery', 'Redis/RabbitMQ 消息队列，多 worker 进程'],
                ['ARQ', 'Python async 版 Celery，Redis 后端'],
                ['BullMQ', 'Node.js 任务队列，Redis 后端'],
                ['进度推送', 'SSE（本演示）或 WebSocket'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: 6, fontSize: 12 }}>
                  <Tag style={{ flexShrink: 0, fontSize: 11 }}>{k}</Tag>
                  <Text type="secondary">{v}</Text>
                </div>
              ))}
            </Space>
          </Card>

          <Card size="small" title="生产架构演进">
            <Space direction="vertical" size={3} style={{ width: '100%' }}>
              {[
                '① 用户提交任务 → HTTP 202 Accepted + task_id',
                '② API Server 将任务写入 Redis Queue',
                '③ Celery Worker 从队列取任务执行',
                '④ Worker 将进度写入 Redis HASH',
                '⑤ 前端轮询或 SSE 订阅进度',
                '⑥ 完成后结果存 DB，通知用户',
              ].map((s, i) => (
                <Text key={i} type="secondary" style={{ fontSize: 12, display: 'block' }}>{s}</Text>
              ))}
            </Space>
          </Card>
        </Space>
      </Col>
    </Row>
  );
}

export default function TaskQueuePage() {
  return (
    <SceneShell
      title="分布式任务队列"
      icon="⚙️"
      demo={<Demo />}
      doc={doc}
      steps={steps}
    />
  );
}
