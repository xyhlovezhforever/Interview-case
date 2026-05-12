import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Empty, List, Space, Tag, Typography, message as antMsg, Tooltip } from 'antd';
import { BellOutlined, CheckOutlined, SendOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface NotifItem {
  id: number;
  type: 'info' | 'success' | 'warning' | 'error';
  title: string;
  content: string;
  link: string;
  is_read: boolean;
  created_at: string;
  unread_count?: number;
}

const TYPE_COLOR: Record<string, string> = {
  info: 'blue', success: 'green', warning: 'orange', error: 'red',
};
const TYPE_LABEL: Record<string, string> = {
  info: '通知', success: '成功', warning: '警告', error: '错误',
};

function Demo() {
  const { accessToken, user } = useAuthStore();
  const [items, setItems] = useState<NotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [connected, setConnected] = useState(false);
  const [sending, setSending] = useState(false);
  const [marking, setMarking] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  const fetchList = async () => {
    try {
      const { data } = await client.get<{ items: NotifItem[]; unread_count: number }>('/notification/list');
      setItems(data.items);
      setUnread(data.unread_count);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    fetchList();
    if (!accessToken) return;
    const url = `/api/notification/stream?token=${encodeURIComponent(accessToken)}`;
    const es = new EventSource(url);
    esRef.current = es;

    es.onopen = () => setConnected(true);
    es.onmessage = (e) => {
      try {
        const msg: NotifItem = JSON.parse(e.data);
        if ((msg as any).type === 'heartbeat' || (msg as any).type === 'connected') {
          if ((msg as any).unread_count !== undefined) setUnread((msg as any).unread_count);
          return;
        }
        setUnread(msg.unread_count ?? 0);
        setItems(prev => [msg, ...prev].slice(0, 50));
      } catch { /* ignore */ }
    };
    es.onerror = () => setConnected(false);

    return () => { es.close(); esRef.current = null; };
  }, [accessToken]);

  const sendDemo = async () => {
    setSending(true);
    try {
      await client.post('/notification/demo/send-batch');
      antMsg.success('已发送 4 条演示通知，稍等 SSE 推送');
    } catch (e: any) {
      antMsg.error(e?.response?.data?.detail ?? '发送失败');
    } finally {
      setSending(false);
    }
  };

  const markRead = async (ids: number[]) => {
    setMarking(true);
    try {
      await client.post('/notification/read', { ids });
      setItems(prev => prev.map(i => ids.includes(i.id) ? { ...i, is_read: true } : i));
      setUnread(prev => Math.max(0, prev - ids.filter(id => !items.find(i => i.id === id)?.is_read).length));
      await fetchList();
    } finally {
      setMarking(false);
    }
  };

  const markAllRead = () => markRead([]);

  const unreadItems = items.filter(i => !i.is_read);

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="演示步骤"
        description="点「发送演示通知」，顶部铃铛数字立即变化（SSE 实时推送）。点条目右侧「已读」按钮，铃铛减少。" />

      {/* 铃铛展示 */}
      <Card size="small" title="实时未读状态（模拟顶栏铃铛）">
        <Space size="large" align="center">
          <Badge count={unread} overflowCount={99}>
            <BellOutlined style={{ fontSize: 36, color: unread > 0 ? '#ef4444' : '#9ca3af' }} />
          </Badge>
          <div>
            <div style={{ fontWeight: 600, fontSize: 16 }}>
              {unread > 0 ? `${unread} 条未读消息` : '暂无未读'}
            </div>
            <Text type="secondary" style={{ fontSize: 12 }}>
              SSE 状态：{connected
                ? <span style={{ color: '#10b981' }}>● 已连接，实时推送中</span>
                : <span style={{ color: '#9ca3af' }}>○ 未连接</span>}
            </Text>
          </div>
        </Space>
      </Card>

      {/* 操作 */}
      <Card size="small" title="操作">
        <Space>
          <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={sendDemo}>
            发送演示通知（4 条）
          </Button>
          <Button icon={<CheckOutlined />} loading={marking} disabled={unreadItems.length === 0} onClick={markAllRead}>
            全部已读
          </Button>
        </Space>
        <div style={{ marginTop: 8 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            当前用户：<b>{user?.username}</b>（通知发给自己）
          </Text>
        </div>
      </Card>

      {/* 消息列表 */}
      <Card size="small" title={`消息列表（${items.length} 条）`}>
        {items.length === 0 ? (
          <Empty description="暂无通知，点上方按钮发送" />
        ) : (
          <List
            size="small"
            dataSource={items}
            renderItem={(item) => (
              <List.Item
                style={{ background: item.is_read ? '#fff' : '#fafffe', borderLeft: item.is_read ? '3px solid transparent' : '3px solid #4f46e5' }}
                actions={[
                  !item.is_read && (
                    <Button key="read" size="small" type="text" onClick={() => markRead([item.id])}>
                      标为已读
                    </Button>
                  ),
                ].filter(Boolean)}
              >
                <List.Item.Meta
                  title={
                    <Space>
                      <Tag color={TYPE_COLOR[item.type]}>{TYPE_LABEL[item.type]}</Tag>
                      <span style={{ fontWeight: item.is_read ? 400 : 600 }}>{item.title}</span>
                      {!item.is_read && <Badge status="processing" />}
                    </Space>
                  }
                  description={
                    <div>
                      <div style={{ color: '#374151', marginBottom: 4 }}>{item.content}</div>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        {new Date(item.created_at).toLocaleString()}
                        {item.link && <> · <a href={item.link}>查看详情 →</a></>}
                      </Text>
                    </div>
                  }
                />
              </List.Item>
            )}
          />
        )}
      </Card>

      {/* 技术说明 */}
      <Card size="small" title="技术实现说明" styles={{ body: { padding: '12px 16px' } }}>
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          {[
            ['未读计数', 'Redis HASH（HINCRBY），O(1) 读写，比 COUNT(*) 快 100 倍'],
            ['实时推送', 'Server-Sent Events（SSE），单向推送，比 WebSocket 轻量'],
            ['持久化', 'SQLite notification 表，断线重连后可拉历史消息'],
            ['多标签页', '同一用户的多个 SSE 连接共享同一个 user_id 的 Queue 列表'],
          ].map(([key, val]) => (
            <div key={key} style={{ display: 'flex', gap: 8, fontSize: 13 }}>
              <Tag style={{ flexShrink: 0 }}>{key}</Tag>
              <Text type="secondary">{val}</Text>
            </div>
          ))}
        </Space>
      </Card>
    </Space>
  );
}

export default function NotificationPage() {
  return <SceneShell title="消息通知中心" demo={<Demo />} doc={doc} steps={steps} />;
}
