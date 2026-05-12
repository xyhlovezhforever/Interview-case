import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Divider,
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
  CheckCircleOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  SendOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text, Paragraph } = Typography;

// ─── Types ──────────────────────────────────────────────────────────────────

type Algorithm = 'fixed_window' | 'sliding_window' | 'token_bucket';

interface AlgoStatus {
  algorithm: Algorithm;
  limit: number;
  remaining: number;
  reset_in: number; // seconds
}

interface StatusResponse {
  fixed_window: AlgoStatus;
  sliding_window: AlgoStatus;
  token_bucket: AlgoStatus;
}

interface LogEntry {
  id: number;
  time: string;
  algorithm: Algorithm;
  status: number; // HTTP status code
  remaining: number | null;
  retryAfter: number | null;
  ok: boolean;
}

// ─── Algo display metadata ───────────────────────────────────────────────────

const ALGO_META: Record<Algorithm, { label: string; color: string; description: string }> = {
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

function colorForRemaining(remaining: number, limit: number): string {
  const ratio = remaining / limit;
  if (ratio > 0.4) return '#10b981'; // green
  if (ratio > 0) return '#f59e0b'; // orange
  return '#ef4444'; // red
}

function statusText(remaining: number, limit: number): string {
  const ratio = remaining / limit;
  if (ratio > 0.4) return '正常';
  if (ratio > 0) return '接近上限';
  return '已限流';
}

function badgeStatus(remaining: number, limit: number): 'success' | 'warning' | 'error' {
  const ratio = remaining / limit;
  if (ratio > 0.4) return 'success';
  if (ratio > 0) return 'warning';
  return 'error';
}

// ─── Status Card ─────────────────────────────────────────────────────────────

function AlgoCard({ status, algo }: { status: AlgoStatus | null; algo: Algorithm }) {
  const meta = ALGO_META[algo];
  if (!status) {
    return (
      <Card size="small" loading style={{ borderTop: `3px solid ${meta.color}` }}>
        <div style={{ height: 80 }} />
      </Card>
    );
  }
  const c = colorForRemaining(status.remaining, status.limit);
  return (
    <Card
      size="small"
      style={{ borderTop: `3px solid ${meta.color}` }}
      title={
        <Space>
          <Badge status={badgeStatus(status.remaining, status.limit)} />
          <Text strong>{meta.label}</Text>
          <Tag color={c} style={{ marginLeft: 4 }}>
            {statusText(status.remaining, status.limit)}
          </Tag>
        </Space>
      }
    >
      <Row gutter={16}>
        <Col span={8}>
          <Statistic
            title="配额上限"
            value={status.limit}
            valueStyle={{ fontSize: 20 }}
          />
        </Col>
        <Col span={8}>
          <Statistic
            title="剩余次数"
            value={status.remaining}
            valueStyle={{ fontSize: 20, color: c }}
          />
        </Col>
        <Col span={8}>
          <Statistic
            title="重置(秒)"
            value={status.reset_in}
            valueStyle={{ fontSize: 20 }}
            suffix="s"
          />
        </Col>
      </Row>
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
        {meta.description}
      </Text>
    </Card>
  );
}

// ─── Log item color ───────────────────────────────────────────────────────────

function logColor(ok: boolean, status: number): string {
  if (ok) return '#10b981';
  if (status === 429) return '#ef4444';
  return '#f59e0b';
}

// ─── Main Demo ────────────────────────────────────────────────────────────────

let logIdSeq = 0;

function Demo() {
  const [allStatus, setAllStatus] = useState<StatusResponse | null>(null);
  const [selectedAlgo, setSelectedAlgo] = useState<Algorithm>('fixed_window');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [sending, setSending] = useState(false);
  const [burstLoading, setBurstLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const pollRef = useRef<number | null>(null);

  // ── Poll status ────────────────────────────────────────────────────────────
  const fetchStatus = useCallback(async () => {
    try {
      const { data } = await client.get<StatusResponse>('/ratelimit/status');
      setAllStatus(data);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    pollRef.current = window.setInterval(fetchStatus, 2000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [fetchStatus]);

  // ── Append log ─────────────────────────────────────────────────────────────
  const appendLog = (entry: Omit<LogEntry, 'id'>) => {
    setLogs((prev) => {
      const next = [{ ...entry, id: ++logIdSeq }, ...prev];
      return next.slice(0, 20);
    });
  };

  // ── Single probe ──────────────────────────────────────────────────────────
  const sendProbe = async (algo: Algorithm = selectedAlgo) => {
    setSending(true);
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    try {
      const { data, headers } = await client.get('/ratelimit/probe', {
        params: { algorithm: algo },
      });
      const remaining = parseInt(headers['x-ratelimit-remaining'] ?? data?.remaining ?? '0', 10);
      appendLog({ time, algorithm: algo, status: 200, remaining, retryAfter: null, ok: true });
      fetchStatus();
    } catch (err: any) {
      const resp = err?.response;
      const status = resp?.status ?? 0;
      const retryAfter = parseInt(resp?.headers?.['retry-after'] ?? '0', 10) || null;
      const remaining = parseInt(resp?.headers?.['x-ratelimit-remaining'] ?? '0', 10);
      appendLog({ time, algorithm: algo, status, remaining, retryAfter, ok: false });
      if (status === 429) {
        message.warning(`[${ALGO_META[algo].label}] 触发限流 429，retry-after: ${retryAfter ?? '?'}s`);
      } else {
        message.error(`请求失败 ${status}`);
      }
      fetchStatus();
    } finally {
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
    } catch {
      message.error('重置失败');
    } finally {
      setResetLoading(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Row gutter={[16, 16]}>
      {/* ─ Left main column ─ */}
      <Col xs={24} lg={17}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          {/* Alert */}
          <Alert
            type="info"
            showIcon
            message="演示步骤"
            description={
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                <li>选择算法，点「发送请求」观察 remaining 递减</li>
                <li>点「连发 15 次」触发 429，看哪种算法先触发</li>
                <li>对比三种算法的 reset_in 差异（令牌桶最快恢复）</li>
                <li>点「重置计数」重新体验</li>
              </ol>
            }
          />

          {/* Status cards */}
          <Row gutter={[12, 12]}>
            {(['fixed_window', 'sliding_window', 'token_bucket'] as Algorithm[]).map((algo) => (
              <Col key={algo} xs={24} sm={8}>
                <AlgoCard
                  algo={algo}
                  status={allStatus ? allStatus[algo] : null}
                />
              </Col>
            ))}
          </Row>

          {/* Operation area */}
          <Card
            title="操作区"
            size="small"
            extra={
              <Button
                size="small"
                icon={<DeleteOutlined />}
                loading={resetLoading}
                onClick={resetAll}
              >
                重置计数
              </Button>
            }
          >
            <Space wrap>
              <Select<Algorithm>
                value={selectedAlgo}
                onChange={setSelectedAlgo}
                style={{ width: 160 }}
                options={[
                  { value: 'fixed_window', label: '固定窗口' },
                  { value: 'sliding_window', label: '滑动窗口' },
                  { value: 'token_bucket', label: '令牌桶' },
                ]}
              />
              <Button
                type="primary"
                icon={<SendOutlined />}
                loading={sending}
                onClick={() => sendProbe()}
              >
                发送请求
              </Button>
              <Tooltip title="顺序发送 15 个请求，预期触发 429">
                <Button
                  danger
                  icon={<SyncOutlined />}
                  loading={burstLoading}
                  onClick={sendBurst}
                >
                  连发 15 次（触发限流）
                </Button>
              </Tooltip>
            </Space>
            <Paragraph style={{ marginTop: 12, marginBottom: 0 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                等价 cURL：
              </Text>
              <br />
              <code style={{ fontSize: 12 }}>
                GET /api/ratelimit/probe?algorithm={selectedAlgo}
              </code>
            </Paragraph>
          </Card>

          {/* Request log */}
          <Card
            title={
              <Space>
                请求历史
                <Tag>{logs.length} 条</Tag>
              </Space>
            }
            size="small"
            extra={
              <Button size="small" onClick={() => setLogs([])}>
                清空
              </Button>
            }
          >
            {logs.length === 0 ? (
              <Text type="secondary">暂无记录，点「发送请求」开始</Text>
            ) : (
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>
                <Timeline
                  items={logs.map((l) => ({
                    key: l.id,
                    dot:
                      l.ok ? (
                        <CheckCircleOutlined style={{ color: '#10b981' }} />
                      ) : l.status === 429 ? (
                        <CloseCircleOutlined style={{ color: '#ef4444' }} />
                      ) : (
                        <ExclamationCircleOutlined style={{ color: '#f59e0b' }} />
                      ),
                    children: (
                      <Space size={6} wrap>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {l.time}
                        </Text>
                        <Tag color={ALGO_META[l.algorithm].color}>
                          {ALGO_META[l.algorithm].label}
                        </Tag>
                        <Tag color={logColor(l.ok, l.status)}>
                          {l.status}
                        </Tag>
                        {l.ok ? (
                          <Text style={{ fontSize: 12 }}>
                            remaining: <b>{l.remaining}</b>
                          </Text>
                        ) : l.status === 429 ? (
                          <Text type="danger" style={{ fontSize: 12 }}>
                            限流！retry-after: {l.retryAfter ?? '?'}s
                          </Text>
                        ) : (
                          <Text type="warning" style={{ fontSize: 12 }}>
                            请求错误
                          </Text>
                        )}
                      </Space>
                    ),
                  }))}
                />
              </div>
            )}
          </Card>
        </Space>
      </Col>

      {/* ─ Right sidebar: algo explanation ─ */}
      <Col xs={24} lg={7}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          {(['fixed_window', 'sliding_window', 'token_bucket'] as Algorithm[]).map((algo) => {
            const meta = ALGO_META[algo];
            return (
              <Card
                key={algo}
                size="small"
                style={{ borderLeft: `4px solid ${meta.color}` }}
                title={
                  <Text strong style={{ color: meta.color }}>
                    {meta.label}
                  </Text>
                }
              >
                {algo === 'fixed_window' && (
                  <>
                    <Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
                      <b>原理：</b>将时间轴切成等长窗口（如 60s），每个窗口内独立计数，到窗口边界后计数清零。
                    </Paragraph>
                    <Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
                      <b>优点：</b>实现最简单，O(1) 复杂度，Redis 一个 INCR + EXPIRE 搞定。
                    </Paragraph>
                    <Paragraph style={{ fontSize: 13, marginBottom: 0 }}>
                      <b>缺点：</b>窗口边界突刺——前后各半个窗口时间内，最多可通过 2× limit 的请求。
                    </Paragraph>
                  </>
                )}
                {algo === 'sliding_window' && (
                  <>
                    <Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
                      <b>原理：</b>以请求到达时间为右端点，动态统计过去 N 秒内的请求数，Redis Sorted Set 实现。
                    </Paragraph>
                    <Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
                      <b>优点：</b>无边界突刺，限流更精准，任意时刻窗口内请求数 ≤ limit。
                    </Paragraph>
                    <Paragraph style={{ fontSize: 13, marginBottom: 0 }}>
                      <b>缺点：</b>每次请求需 ZADD + ZREMRANGEBYSCORE + ZCARD，比固定窗口多 2~3 个命令；历史数据占内存。
                    </Paragraph>
                  </>
                )}
                {algo === 'token_bucket' && (
                  <>
                    <Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
                      <b>原理：</b>桶容量上限为 burst，以固定速率 rate/s 注入令牌，每次请求消耗 1 个令牌，桶空则拒绝。
                    </Paragraph>
                    <Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
                      <b>优点：</b>允许短时突发（桶满时），同时长期限制平均速率，体验友好。
                    </Paragraph>
                    <Paragraph style={{ fontSize: 13, marginBottom: 0 }}>
                      <b>缺点：</b>需在 Redis 中持久化「last_refill_time + tokens」两个字段，逻辑稍复杂；时钟漂移需注意。
                    </Paragraph>
                  </>
                )}
                <Divider style={{ margin: '8px 0' }} />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  适用：
                  {algo === 'fixed_window' && '低流量、对精度要求不高的内部接口'}
                  {algo === 'sliding_window' && '对公平性要求高的用户级 API 限流'}
                  {algo === 'token_bucket' && 'API Gateway、有突发需求的 B 端接口'}
                </Text>
              </Card>
            );
          })}
        </Space>
      </Col>
    </Row>
  );
}

export default function RateLimitPage() {
  return (
    <SceneShell
      title="接口限流"
      icon="🚦"
      demo={<Demo />}
      doc={doc}
      steps={steps}
    />
  );
}
