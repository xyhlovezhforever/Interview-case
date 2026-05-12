import { useEffect, useRef, useState, useCallback } from 'react';
import { Avatar, Badge, Button, Card, Input, List, Space, Tag, Typography, Tooltip } from 'antd';
import { SendOutlined, UserOutlined, WifiOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { chatApi } from '@/api/chat';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;
const { TextArea } = Input;

interface ChatMessage {
  type: 'message' | 'system' | 'pong';
  id?: number;
  user_id?: number;
  username?: string;
  display_name?: string;
  content?: string;
  ts?: string;
  event?: 'join' | 'leave';
  online?: { user_id: number; username: string; display_name: string }[];
}

type WSStatus = 'connecting' | 'open' | 'closed';

function Demo() {
  const { accessToken, user } = useAuthStore();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [online, setOnline] = useState<{ user_id: number; username: string; display_name: string }[]>([]);
  const [status, setStatus] = useState<WSStatus>('connecting');
  const [draft, setDraft] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);
  const heartbeatRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  };

  const connect = useCallback(() => {
    if (!accessToken) return;
    setStatus('connecting');
    const url = `ws://${location.host}/api/chat/ws?token=${encodeURIComponent(accessToken)}&room_id=lobby`;
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus('open');
      retryRef.current = 0;
      // 心跳 25s 一次
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      heartbeatRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
      }, 25000);
    };

    ws.onmessage = (e) => {
      try {
        const data: ChatMessage = JSON.parse(e.data);
        if (data.type === 'pong') return;
        if (data.type === 'system' && data.online) {
          setOnline(data.online);
        }
        setMessages((prev) => [...prev, data]);
        scrollToBottom();
      } catch {
        /* ignore */
      }
    };

    ws.onclose = () => {
      setStatus('closed');
      if (heartbeatRef.current) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
      // 指数退避重连: 1s 2s 4s ... 最多 30s
      const delay = Math.min(30000, 1000 * 2 ** retryRef.current++);
      window.setTimeout(connect, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [accessToken]);

  useEffect(() => {
    // 进入页面先拉历史
    chatApi.history('lobby', 50).then((history) => {
      setMessages(history.map((m) => ({ type: 'message', ...m })));
      scrollToBottom();
    });
    connect();
    return () => {
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connect]);

  const sendMessage = () => {
    const content = draft.trim();
    if (!content || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'message', content }));
    setDraft('');
  };

  return (
    <div style={{ display: 'flex', gap: 16, height: 'calc(100vh - 280px)' }}>
      <Card
        size="small"
        title={
          <Space>
            <Badge status={status === 'open' ? 'success' : status === 'connecting' ? 'processing' : 'error'} />
            公共大厅 (lobby)
            <Tag color={status === 'open' ? 'green' : status === 'connecting' ? 'blue' : 'red'}>
              {status === 'open' ? '已连接' : status === 'connecting' ? '连接中' : '已断开'}
            </Tag>
          </Space>
        }
        style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
        styles={{ body: { flex: 1, display: 'flex', flexDirection: 'column', padding: 0 } }}
      >
        <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '12px 16px', background: '#fafafa' }}>
          {messages.map((m, i) => {
            if (m.type === 'system') {
              return (
                <div key={i} style={{ textAlign: 'center', color: '#9ca3af', fontSize: 12, margin: '8px 0' }}>
                  {m.display_name || m.username} {m.event === 'join' ? '加入' : '离开'}了大厅
                </div>
              );
            }
            const isSelf = m.user_id === user?.id;
            return (
              <div
                key={`${m.id ?? i}`}
                style={{
                  display: 'flex',
                  flexDirection: isSelf ? 'row-reverse' : 'row',
                  marginBottom: 12,
                  gap: 8,
                }}
              >
                <Avatar icon={<UserOutlined />} style={{ background: isSelf ? '#4f46e5' : '#10b981', flexShrink: 0 }} />
                <div style={{ maxWidth: '70%' }}>
                  <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 2, textAlign: isSelf ? 'right' : 'left' }}>
                    {m.username} · {m.ts ? new Date(m.ts).toLocaleTimeString() : ''}
                  </div>
                  <div
                    style={{
                      background: isSelf ? '#4f46e5' : '#fff',
                      color: isSelf ? '#fff' : '#1f2937',
                      padding: '8px 12px',
                      borderRadius: 8,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                    }}
                  >
                    {m.content}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ borderTop: '1px solid #f0f0f0', padding: 12, background: '#fff' }}>
          <Space.Compact style={{ width: '100%' }}>
            <TextArea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={status === 'open' ? '输入消息,Enter 发送,Shift+Enter 换行' : '连接中...'}
              autoSize={{ minRows: 1, maxRows: 4 }}
              onPressEnter={(e) => {
                if (!e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              disabled={status !== 'open'}
            />
            <Button type="primary" icon={<SendOutlined />} onClick={sendMessage} disabled={status !== 'open' || !draft.trim()}>
              发送
            </Button>
          </Space.Compact>
        </div>
      </Card>

      <Card
        size="small"
        title={
          <Space>
            <WifiOutlined /> 在线用户 ({online.length})
          </Space>
        }
        style={{ width: 220 }}
      >
        <List
          size="small"
          dataSource={online}
          locale={{ emptyText: '暂无在线用户' }}
          renderItem={(u) => (
            <List.Item>
              <Space>
                <Avatar size="small" icon={<UserOutlined />} style={{ background: u.user_id === user?.id ? '#4f46e5' : '#10b981' }} />
                <Text>{u.display_name || u.username}</Text>
                {u.user_id === user?.id && <Tag color="purple">我</Tag>}
              </Space>
            </List.Item>
          )}
        />
        <div style={{ marginTop: 12 }}>
          <Tooltip title="打开第二个无痕窗口登录另一个账号即可看到效果">
            <Text type="secondary" style={{ fontSize: 11 }}>
              💡 试试开多个窗口
            </Text>
          </Tooltip>
        </div>
      </Card>
    </div>
  );
}

export default function ChatPage() {
  return <SceneShell title="实时聊天" demo={<Demo />} doc={doc} steps={steps} />;
}
