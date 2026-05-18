import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Avatar,
  Button,
  Card,
  Col,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Timeline,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  HeartFilled,
  HeartOutlined,
  StarFilled,
  StarOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text, Paragraph } = Typography;

// ─── Types ────────────────────────────────────────────────────────────────────

interface Post {
  id: number;
  author: string;
  avatar: string;
  content: string;
  likes: number;
  collects: number;
  liked: boolean;
  collected: boolean;
  created_at: string;
}

// 操作日志条目
interface OpLog {
  id: number;
  postId: number;
  action: string;
  phase: 'optimistic' | 'confirmed' | 'reverted';
  ts: string;
}

// ─── Post Card ────────────────────────────────────────────────────────────────

function PostCard({
  post,
  onLike,
  onCollect,
  actionLoading,
}: {
  post: Post;
  onLike: (id: number) => void;
  onCollect: (id: number) => void;
  actionLoading: Record<string, boolean>;
}) {
  return (
    <Card
      size="small"
      style={{ marginBottom: 10, borderLeft: post.liked ? '3px solid #ef4444' : undefined }}
    >
      <div style={{ display: 'flex', gap: 10 }}>
        <Avatar style={{ background: '#4f46e5', flexShrink: 0 }}>{post.avatar}</Avatar>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text strong style={{ fontSize: 13 }}>{post.author}</Text>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {new Date(post.created_at).toLocaleDateString()}
            </Text>
          </div>
          <Paragraph
            ellipsis={{ rows: 2, expandable: true }}
            style={{ fontSize: 13, margin: '4px 0 8px', color: '#374151' }}
          >
            {post.content}
          </Paragraph>
          <Space>
            <Button
              size="small"
              type={post.liked ? 'primary' : 'default'}
              danger={post.liked}
              icon={post.liked ? <HeartFilled /> : <HeartOutlined />}
              loading={actionLoading[`like-${post.id}`]}
              onClick={() => onLike(post.id)}
              style={{ transition: 'all 0.15s' }}
            >
              {post.likes}
            </Button>
            <Button
              size="small"
              type={post.collected ? 'primary' : 'default'}
              icon={post.collected ? <StarFilled /> : <StarOutlined />}
              loading={actionLoading[`collect-${post.id}`]}
              onClick={() => onCollect(post.id)}
              style={{ color: post.collected ? '#f59e0b' : undefined, transition: 'all 0.15s' }}
            >
              {post.collects}
            </Button>
          </Space>
        </div>
      </div>
    </Card>
  );
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

let logSeq = 0;

function Demo() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [failRate, setFailRate] = useState(0);
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  const [logs, setLogs] = useState<OpLog[]>([]);

  const addLog = (entry: Omit<OpLog, 'id'>) => {
    setLogs(prev => [{ ...entry, id: ++logSeq }, ...prev].slice(0, 20));
  };

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await client.get<{ posts: Post[] }>('/optimistic/posts');
      setPosts(data.posts);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPosts(); }, [fetchPosts]);

  const setFailRateRemote = async (rate: number) => {
    await client.post('/optimistic/simulate-fail', { rate });
    setFailRate(rate);
    if (rate > 0) {
      message.warning(`已开启模拟故障：${rate * 100}% 概率失败`);
    } else {
      message.success('已关闭故障模拟，接口正常');
    }
  };

  // 核心：乐观更新逻辑
  const optimisticAction = async (
    postId: number,
    actionKey: string,
    apiCall: () => Promise<any>,
    optimisticUpdate: (posts: Post[]) => Post[],
    revert: (posts: Post[]) => Post[],
  ) => {
    const ts = new Date().toLocaleTimeString();

    // 1. 立即更新 UI（乐观）
    setPosts(prev => optimisticUpdate(prev));
    addLog({ postId, action: actionKey, phase: 'optimistic', ts });

    setActionLoading(l => ({ ...l, [actionKey]: true }));
    try {
      // 2. 等服务器确认
      await apiCall();
      addLog({ postId, action: actionKey, phase: 'confirmed', ts: new Date().toLocaleTimeString() });
    } catch (e: any) {
      // 3. 失败 → 回滚
      setPosts(prev => revert(prev));
      addLog({ postId, action: actionKey, phase: 'reverted', ts: new Date().toLocaleTimeString() });
      message.error(`操作失败，已回滚！（${e?.response?.data?.detail ?? '服务错误'}）`);
    } finally {
      setActionLoading(l => ({ ...l, [actionKey]: false }));
    }
  };

  const handleLike = (postId: number) => {
    const post = posts.find(p => p.id === postId)!;
    const wasLiked = post.liked;
    optimisticAction(
      postId,
      `like-${postId}`,
      () => client.post(`/optimistic/posts/${postId}/like`),
      // 乐观：切换状态
      posts => posts.map(p => p.id === postId
        ? { ...p, liked: !wasLiked, likes: wasLiked ? p.likes - 1 : p.likes + 1 }
        : p),
      // 回滚：恢复原状态
      posts => posts.map(p => p.id === postId
        ? { ...p, liked: wasLiked, likes: wasLiked ? p.likes + 1 : p.likes - 1 }
        : p),
    );
  };

  const handleCollect = (postId: number) => {
    const post = posts.find(p => p.id === postId)!;
    const wasCollected = post.collected;
    optimisticAction(
      postId,
      `collect-${postId}`,
      () => client.post(`/optimistic/posts/${postId}/collect`),
      posts => posts.map(p => p.id === postId
        ? { ...p, collected: !wasCollected, collects: wasCollected ? p.collects - 1 : p.collects + 1 }
        : p),
      posts => posts.map(p => p.id === postId
        ? { ...p, collected: wasCollected, collects: wasCollected ? p.collects + 1 : p.collects - 1 }
        : p),
    );
  };

  const phaseColor = {
    optimistic: '#4f46e5',
    confirmed: '#10b981',
    reverted: '#ef4444',
  };
  const phaseLabel = {
    optimistic: '乐观更新',
    confirmed: '服务确认',
    reverted: '回滚！',
  };

  return (
    <Row gutter={[16, 16]}>
      {/* ─ 左：控制区 + 帖子列表 ─ */}
      <Col xs={24} lg={16}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            message="演示步骤"
            description={
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                <li>正常点击「❤️」或「⭐」，立即响应，右侧日志显示<b>乐观更新→服务确认</b></li>
                <li>开启「模拟故障 100%」，再点赞，UI 立即变了，但 300ms 后自动<b>回滚</b></li>
                <li>对比感受：有无乐观更新的用户体验差异</li>
              </ol>
            }
          />

          {/* 故障控制 */}
          <Card size="small" title={<Space><WarningOutlined />故障模拟控制</Space>}>
            <Space wrap>
              <Text>失败率：</Text>
              <Radio.Group
                value={failRate}
                onChange={e => setFailRateRemote(e.target.value)}
                optionType="button"
                buttonStyle="solid"
              >
                <Radio.Button value={0}><span style={{ color: '#10b981' }}>正常（0%）</span></Radio.Button>
                <Radio.Button value={0.5}><span style={{ color: '#f59e0b' }}>50% 失败</span></Radio.Button>
                <Radio.Button value={1}><span style={{ color: '#ef4444' }}>100% 失败</span></Radio.Button>
              </Radio.Group>
              {failRate > 0 && (
                <Tag color="red" icon={<ThunderboltOutlined />}>
                  模拟故障已开启：每次操作 {failRate * 100}% 概率失败并回滚
                </Tag>
              )}
            </Space>
          </Card>

          {/* 帖子列表 */}
          {loading ? (
            <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
          ) : (
            posts.map(post => (
              <PostCard
                key={post.id}
                post={post}
                onLike={handleLike}
                onCollect={handleCollect}
                actionLoading={actionLoading}
              />
            ))
          )}
        </Space>
      </Col>

      {/* ─ 右：操作日志 + 原理说明 ─ */}
      <Col xs={24} lg={8}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Card
            size="small"
            title="操作日志（实时）"
            extra={<Button size="small" onClick={() => setLogs([])}>清空</Button>}
          >
            {logs.length === 0 ? (
              <Text type="secondary">点击点赞或收藏，日志出现在这里</Text>
            ) : (
              <div style={{ maxHeight: 380, overflowY: 'auto' }}>
                <Timeline
                  items={logs.map(l => ({
                    key: l.id,
                    color: phaseColor[l.phase],
                    children: (
                      <Space size={4} wrap>
                        <Text type="secondary" style={{ fontSize: 11 }}>{l.ts}</Text>
                        <Tag color={phaseColor[l.phase]} style={{ fontSize: 11 }}>
                          {phaseLabel[l.phase]}
                        </Tag>
                        <Text style={{ fontSize: 12 }}>
                          帖子#{l.postId} {l.action.startsWith('like') ? '点赞' : '收藏'}
                        </Text>
                      </Space>
                    ),
                  }))}
                />
              </div>
            )}
          </Card>

          <Card size="small" title="乐观更新核心流程">
            <Space direction="vertical" size={4}>
              {[
                ['① 用户操作', '立即更新本地 state（不等网络）'],
                ['② 发起请求', '同时向服务器发送请求'],
                ['③-A 成功', '服务器确认，乐观状态保留'],
                ['③-B 失败', '回滚 state 到操作前的值'],
                ['④ 提示用户', '失败时展示错误 toast'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: 6, fontSize: 12 }}>
                  <Tag style={{ flexShrink: 0, fontSize: 11 }}>{k}</Tag>
                  <Text type="secondary">{v}</Text>
                </div>
              ))}
            </Space>
          </Card>

          <Card size="small" title="适用 vs 不适用">
            <Space direction="vertical" size={4}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                ✅ <b>适用</b>：点赞、收藏、关注、已读标记（失败影响小，操作成功率高）
              </Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                ❌ <b>不适用</b>：支付、下单、余额扣减（失败影响大，必须服务器确认）
              </Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                ⚠️ 幂等性：后端接口必须设计为幂等，重试不产生副作用
              </Text>
            </Space>
          </Card>
        </Space>
      </Col>
    </Row>
  );
}

export default function OptimisticPage() {
  return (
    <SceneShell
      title="乐观更新（Optimistic UI）"
      icon="⚡"
      demo={<Demo />}
      doc={doc}
      steps={steps}
    />
  );
}
