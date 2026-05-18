import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Badge, Button, Card, Input, Space, Tag, Tooltip, Typography } from 'antd';
import { TeamOutlined, UserOutlined, WifiOutlined } from '@ant-design/icons';
import * as Y from 'yjs';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;
const { TextArea } = Input;

type WSStatus = 'connecting' | 'open' | 'closed';

interface OnlineUser {
  user_id: number;
  username: string;
  display_name: string;
  color: string;
}

function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function Demo() {
  const { accessToken, user } = useAuthStore();
  const [room, setRoom] = useState('default');
  const [activeRoom, setActiveRoom] = useState('default');
  const [status, setStatus] = useState<WSStatus>('connecting');
  const [online, setOnline] = useState<OnlineUser[]>([]);
  const [text, setText] = useState('');
  const [systemMsg, setSystemMsg] = useState<string>('');

  const docRef = useRef<Y.Doc | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const localOriginRef = useRef<Record<string, unknown>>({}); // 区分本地/远端修改
  const retryRef = useRef(0);
  const heartbeatRef = useRef<number | null>(null);
  const applyingRemoteRef = useRef(false);

  const wsUrl = useMemo(() => {
    if (!accessToken) return null;
    return `ws://${location.host}/api/collab/ws?token=${encodeURIComponent(accessToken)}&room=${encodeURIComponent(activeRoom)}`;
  }, [accessToken, activeRoom]);

  // 建立 Y.Doc + WebSocket 连接
  useEffect(() => {
    if (!wsUrl) return;

    // 每次切房间重建 Y.Doc，避免历史串房间
    const ydoc = new Y.Doc();
    docRef.current = ydoc;
    const ytext = ydoc.getText('content');

    // 本地状态镜像
    setText('');
    setSystemMsg('');

    // 当 ytext 变化时同步到 React state
    const observeFn = () => {
      const value = ytext.toString();
      applyingRemoteRef.current = true;
      setText(value);
      // microtask 后清除标志
      Promise.resolve().then(() => {
        applyingRemoteRef.current = false;
      });
    };
    ytext.observe(observeFn);

    // 监听 doc 更新 → 发到服务器（区分发起方）
    const updateHandler = (update: Uint8Array, origin: unknown) => {
      // 远端来的 update 不再回发
      if (origin === 'remote') return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'update', data: bytesToB64(update) }));
      }
    };
    ydoc.on('update', updateHandler);

    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      setStatus('connecting');
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('open');
        retryRef.current = 0;
        if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
        }, 25000);
      };

      ws.onmessage = (e) => {
        let msg: any;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        if (msg.type === 'pong') return;

        if (msg.type === 'sync-replay') {
          const updates: string[] = msg.updates || [];
          Y.transact(
            ydoc,
            () => {
              for (const b64 of updates) {
                Y.applyUpdate(ydoc, b64ToBytes(b64));
              }
            },
            'remote',
          );
          return;
        }

        if (msg.type === 'update') {
          Y.applyUpdate(ydoc, b64ToBytes(msg.data), 'remote');
          return;
        }

        if (msg.type === 'system') {
          setOnline(msg.online || []);
          setSystemMsg(`${msg.display_name || msg.username} ${msg.event === 'join' ? '加入了' : '离开了'}房间`);
          window.setTimeout(() => setSystemMsg(''), 2500);
        }
      };

      ws.onclose = () => {
        setStatus('closed');
        if (heartbeatRef.current) {
          window.clearInterval(heartbeatRef.current);
          heartbeatRef.current = null;
        }
        if (cancelled) return;
        const delay = Math.min(30000, 1000 * 2 ** retryRef.current++);
        window.setTimeout(connect, delay);
      };

      ws.onerror = () => ws.close();
    };

    connect();

    return () => {
      cancelled = true;
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      ytext.unobserve(observeFn);
      ydoc.off('update', updateHandler);
      ydoc.destroy();
      docRef.current = null;
    };
  }, [wsUrl]);

  // textarea 改动 → 计算 diff 写入 Y.Text
  const onChange = (next: string) => {
    if (applyingRemoteRef.current) return;
    const ydoc = docRef.current;
    if (!ydoc) {
      setText(next);
      return;
    }
    const ytext = ydoc.getText('content');
    const current = ytext.toString();
    if (next === current) return;
    // 朴素 diff：找前缀公共部分 + 后缀公共部分，中间段 replace
    let start = 0;
    while (start < current.length && start < next.length && current[start] === next[start]) start++;
    let endA = current.length;
    let endB = next.length;
    while (endA > start && endB > start && current[endA - 1] === next[endB - 1]) {
      endA--;
      endB--;
    }
    ydoc.transact(() => {
      if (endA > start) ytext.delete(start, endA - start);
      if (endB > start) ytext.insert(start, next.slice(start, endB));
    }, localOriginRef.current);
    // observe 会同步 setText
  };

  const switchRoom = () => {
    const r = (room || '').trim() || 'default';
    setActiveRoom(r);
  };

  const statusBadge =
    status === 'open' ? 'success' : status === 'connecting' ? 'processing' : 'error';
  const statusText = status === 'open' ? '已连接' : status === 'connecting' ? '连接中' : '已断开';

  return (
    <div style={{ display: 'flex', gap: 16, height: 'calc(100vh - 280px)' }}>
      <Card
        size="small"
        title={
          <Space>
            <Badge status={statusBadge} />
            <TeamOutlined /> 房间 <Tag color="blue">{activeRoom}</Tag>
            <Tag color={status === 'open' ? 'green' : status === 'connecting' ? 'blue' : 'red'}>{statusText}</Tag>
          </Space>
        }
        extra={
          <Space>
            <Input
              size="small"
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              placeholder="切换房间名"
              style={{ width: 140 }}
              onPressEnter={switchRoom}
            />
            <Button size="small" type="primary" onClick={switchRoom}>切换</Button>
          </Space>
        }
        style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
        styles={{ body: { flex: 1, display: 'flex', flexDirection: 'column', padding: 0 } }}
      >
        <div
          style={{
            padding: '6px 12px',
            background: '#fafafa',
            borderBottom: '1px solid #f0f0f0',
            fontSize: 12,
            color: '#6b7280',
            minHeight: 26,
          }}
        >
          {systemMsg || '💡 在两个浏览器窗口打开本页（其中一个无痕），同房间编辑会实时同步'}
        </div>
        <TextArea
          value={text}
          onChange={(e) => onChange(e.target.value)}
          placeholder={status === 'open' ? '开始输入，多人会实时看到...' : '连接中...'}
          autoSize={{ minRows: 10 }}
          style={{ flex: 1, border: 'none', borderRadius: 0, fontSize: 14, resize: 'none', padding: 16 }}
          disabled={status === 'closed'}
        />
        <div
          style={{
            borderTop: '1px solid #f0f0f0',
            padding: '6px 12px',
            fontSize: 11,
            color: '#9ca3af',
            background: '#fafbff',
          }}
        >
          字符数 {text.length} · Y.Text CRDT · 增量按 base64 走 WebSocket · 本进程内存广播
        </div>
      </Card>

      <Card
        size="small"
        title={
          <Space>
            <WifiOutlined /> 在线 ({online.length})
          </Space>
        }
        style={{ width: 220 }}
      >
        {online.length === 0 ? (
          <Text type="secondary" style={{ fontSize: 12 }}>暂无（含你自己也未上报）</Text>
        ) : (
          online.map((u) => (
            <div key={u.user_id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Avatar size="small" icon={<UserOutlined />} style={{ background: u.color }} />
              <Text style={{ fontSize: 13 }}>{u.display_name || u.username}</Text>
              {u.user_id === user?.id && <Tag color="purple">我</Tag>}
            </div>
          ))
        )}
        <div style={{ marginTop: 12, borderTop: '1px dashed #e5e7eb', paddingTop: 8 }}>
          <Tooltip title="同一账号在多窗口也可以演示，但建议无痕窗口换账号">
            <Text type="secondary" style={{ fontSize: 11 }}>
              💡 试试断网 5s 后改文字，再恢复网络 — Yjs 会自动合并
            </Text>
          </Tooltip>
        </div>
      </Card>
    </div>
  );
}

export default function CollabPage() {
  return <SceneShell title="协同编辑（Yjs + WebSocket）" icon="🤝" demo={<Demo />} doc={doc} steps={steps} />;
}
