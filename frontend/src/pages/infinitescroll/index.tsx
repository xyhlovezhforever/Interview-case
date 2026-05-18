import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Avatar,
  Button,
  Card,
  Col,
  Empty,
  Row,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CommentOutlined,
  FireOutlined,
  HeartOutlined,
  PictureOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text, Paragraph } = Typography;

// ─── Types ────────────────────────────────────────────────────────────────────

interface FeedItem {
  id: number;
  author: string;
  topic: string;
  content: string;
  has_image: string | null;
  likes: number;
  comments: number;
  minutes_ago: number;
}

// ─── 单条 Feed 卡片 ───────────────────────────────────────────────────────────

function FeedCard({ item }: { item: FeedItem }) {
  const timeStr = item.minutes_ago < 60
    ? `${item.minutes_ago} 分钟前`
    : item.minutes_ago < 1440
    ? `${Math.floor(item.minutes_ago / 60)} 小时前`
    : `${Math.floor(item.minutes_ago / 1440)} 天前`;

  return (
    <Card
      size="small"
      style={{ marginBottom: 8 }}
      styles={{ body: { padding: '12px 14px' } }}
    >
      <div style={{ display: 'flex', gap: 10 }}>
        <Avatar style={{ background: '#4f46e5', flexShrink: 0 }}>
          {item.author.slice(-2)}
        </Avatar>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <Text strong style={{ fontSize: 13 }}>{item.author}</Text>
            <Tag color="blue" style={{ fontSize: 10, margin: 0 }}>{item.topic}</Tag>
            <Text type="secondary" style={{ fontSize: 11, marginLeft: 'auto' }}>{timeStr}</Text>
          </div>
          <Paragraph
            ellipsis={{ rows: 3 }}
            style={{ fontSize: 13, margin: '0 0 8px', color: '#374151' }}
          >
            {item.content}
          </Paragraph>
          {item.has_image && (
            <div style={{
              height: 60,
              background: '#f3f4f6',
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 8,
              fontSize: 24,
            }}>
              {item.has_image} 图片内容
            </div>
          )}
          <Space size={16}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              <HeartOutlined /> {item.likes}
            </Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              <CommentOutlined /> {item.comments}
            </Text>
            <Text type="secondary" style={{ fontSize: 11 }}>ID #{item.id}</Text>
          </Space>
        </div>
      </div>
    </Card>
  );
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

function Demo() {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [fetchCount, setFetchCount] = useState(0);
  const [total, setTotal] = useState(0);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const fetchMore = useCallback(async (cursorVal: number | null, replace = false) => {
    if (loading) return;
    setLoading(true);
    try {
      const params: Record<string, any> = { limit: 8 };
      if (cursorVal !== null) params.cursor = cursorVal;
      const { data } = await client.get<{
        items: FeedItem[];
        has_more: boolean;
        next_cursor: number | null;
        total: number;
      }>('/infinitescroll/feed', { params });

      setItems(prev => replace ? data.items : [...prev, ...data.items]);
      setHasMore(data.has_more);
      setCursor(data.next_cursor);
      setTotal(data.total);
      setFetchCount(c => c + 1);
    } catch {
      message.error('加载失败，请重试');
    } finally {
      setLoading(false);
    }
  }, [loading]);

  // 初次加载
  useEffect(() => { fetchMore(null, true); }, []);

  // IntersectionObserver 监听哨兵元素
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loading) {
          fetchMore(cursor);
        }
      },
      { rootMargin: '200px' }  // 提前 200px 触发，避免空白
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loading, cursor, fetchMore]);

  const refresh = () => {
    setItems([]);
    setCursor(null);
    setHasMore(true);
    setFetchCount(0);
    fetchMore(null, true);
  };

  return (
    <Row gutter={[16, 16]}>
      {/* ─ 左：Feed 流 ─ */}
      <Col xs={24} lg={16}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            message="滚动到底部自动加载更多（IntersectionObserver + 游标分页）"
            description="每次加载 8 条，总共 200 条。注意：使用游标分页，不用 offset，不会因为新增内容而错位。"
          />

          {/* 状态栏 */}
          <Card size="small">
            <Row gutter={12} align="middle">
              <Col flex={1}>
                <Space wrap>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    已加载 <b>{items.length}</b> / {total} 条
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    API 请求次数：<b>{fetchCount}</b>
                  </Text>
                  {cursor !== null && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      当前游标：<b>#{cursor}</b>
                    </Text>
                  )}
                  {!hasMore && (
                    <Tag color="green">已全部加载完毕</Tag>
                  )}
                </Space>
              </Col>
              <Col>
                <Button size="small" icon={<ReloadOutlined />} onClick={refresh}>
                  重置
                </Button>
              </Col>
            </Row>
          </Card>

          {/* 内容列表 */}
          {items.map(item => <FeedCard key={item.id} item={item} />)}

          {/* 哨兵元素：触碰它就加载下一页 */}
          <div ref={sentinelRef} style={{ height: 1 }} />

          {/* 加载中 & 已加载完 */}
          {loading && (
            <div style={{ textAlign: 'center', padding: '16px 0' }}>
              <Spin /> <Text type="secondary" style={{ marginLeft: 8 }}>加载中…</Text>
            </div>
          )}
          {!hasMore && !loading && (
            <div style={{ textAlign: 'center', padding: '16px 0' }}>
              <Text type="secondary">— 已经到底了 —</Text>
            </div>
          )}
        </Space>
      </Col>

      {/* ─ 右：原理说明 ─ */}
      <Col xs={24} lg={8}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Card size="small" title="IntersectionObserver 原理">
            <Space direction="vertical" size={4}>
              {[
                ['哨兵元素', '列表底部放一个 1px 的 div'],
                ['Observer', 'new IntersectionObserver(callback, {rootMargin:"200px"})'],
                ['触发时机', '哨兵进入视口（提前 200px）'],
                ['加载动作', '调用 fetchMore(cursor)'],
                ['全部加载', 'hasMore=false 时停止观察'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: 6, fontSize: 12 }}>
                  <Tag style={{ flexShrink: 0, fontSize: 11 }}>{k}</Tag>
                  <Text type="secondary">{v}</Text>
                </div>
              ))}
            </Space>
          </Card>

          <Card size="small" title="游标分页 vs Offset 分页">
            <Space direction="vertical" size={4}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                <b>Offset 分页</b>：LIMIT 10 OFFSET 100<br />
                ❌ 第 2 页有新帖插入 → 第 3 页内容跳跃/重复<br />
                ❌ 深翻页性能差（MySQL 需扫描 offset 行）
              </Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                <b>游标分页</b>：WHERE id &lt; cursor ORDER BY id DESC LIMIT 10<br />
                ✅ 新内容不影响已加载页<br />
                ✅ O(log N) 索引查找，深翻页性能稳定
              </Text>
            </Space>
          </Card>

          <Card size="small" title="常见问题">
            <Space direction="vertical" size={4}>
              {[
                ['防重加载', 'loading ref，Observer 触发时先检查'],
                ['竞态请求', 'AbortController 取消过时请求'],
                ['内存占用', '超长列表用虚拟列表裁剪旧节点'],
                ['返回顶部', '列表 ref + scrollIntoView'],
                ['下拉刷新', 'touch event / react-pull-to-refresh'],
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

export default function InfiniteScrollPage() {
  return (
    <SceneShell
      title="无限滚动（Infinite Scroll）"
      icon="♾️"
      demo={<Demo />}
      doc={doc}
      steps={steps}
    />
  );
}
