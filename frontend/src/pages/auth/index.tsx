import { Alert, Button, Card, Descriptions, Divider, Space, Table, Tag, Timeline, Typography, message } from 'antd';
import { useState } from 'react';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text, Paragraph } = Typography;

const PROBE_APIS: { code: string; label: string; method: 'get' | 'post'; url: string }[] = [
  { code: 'seckill:join', label: '查询秒杀活动 (seckill:join)', method: 'get', url: '/seckill/activities' },
  { code: 'seckill:manage', label: '预热秒杀库存 (seckill:manage, 仅 admin)', method: 'post', url: '/seckill/admin/warmup' },
  { code: 'lowcode:edit', label: '加载低代码 schema (lowcode:edit, 仅 admin)', method: 'get', url: '/lowcode/schemas' },
  { code: 'chat:send', label: '聊天历史 (chat:send)', method: 'get', url: '/chat/history?room_id=lobby&limit=1' },
];

interface RotationLog {
  ts: string;
  action: 'rotate' | 'replay';
  oldJti?: string;
  newJti?: string;
  status: 'success' | 'fail';
  detail?: string;
}

function Demo() {
  const { user, accessToken, refreshToken, setTokens, clear } = useAuthStore();
  const [results, setResults] = useState<Record<string, { status: number; body: string }>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [replaying, setReplaying] = useState(false);
  // 保留「上一个 refresh token」用于演示重放
  const [prevRefresh, setPrevRefresh] = useState<string | null>(null);
  const [logs, setLogs] = useState<RotationLog[]>([]);

  const addLog = (entry: RotationLog) => {
    setLogs((p) => [entry, ...p].slice(0, 8));
  };

  const probe = async (key: string, method: 'get' | 'post', url: string) => {
    try {
      const resp = method === 'get' ? await client.get(url) : await client.post(url);
      setResults((p) => ({ ...p, [key]: { status: resp.status, body: JSON.stringify(resp.data).slice(0, 200) } }));
    } catch (e: any) {
      setResults((p) => ({
        ...p,
        [key]: {
          status: e?.response?.status ?? 0,
          body: JSON.stringify(e?.response?.data ?? { error: e?.message }).slice(0, 200),
        },
      }));
    }
  };

  const manualRefresh = async () => {
    if (!refreshToken) return;
    setRefreshing(true);
    const oldToken = refreshToken;
    const oldJti = parseJwt(oldToken)?.jti as string | undefined;
    try {
      const { data } = await client.post('/auth/refresh', { refresh_token: oldToken });
      const newJti = parseJwt(data.refresh_token)?.jti as string | undefined;
      setTokens(data.access_token, data.refresh_token);
      // 保留旧 token,用于稍后演示「重放攻击会被拒绝」
      setPrevRefresh(oldToken);
      addLog({
        ts: new Date().toLocaleTimeString(),
        action: 'rotate',
        oldJti: oldJti?.slice(0, 8),
        newJti: newJti?.slice(0, 8),
        status: 'success',
      });
      message.success(`refresh 成功 · 新 jti=${newJti?.slice(0, 8)}…`);
    } catch (e: any) {
      addLog({
        ts: new Date().toLocaleTimeString(),
        action: 'rotate',
        oldJti: oldJti?.slice(0, 8),
        status: 'fail',
        detail: e?.response?.data?.detail,
      });
      message.error(e?.response?.data?.detail ?? 'refresh 失败');
    } finally {
      setRefreshing(false);
    }
  };

  const replayOldRefresh = async () => {
    if (!prevRefresh) return;
    setReplaying(true);
    const oldJti = parseJwt(prevRefresh)?.jti as string | undefined;
    try {
      await client.post('/auth/refresh', { refresh_token: prevRefresh });
      // 不应该走到这里
      addLog({
        ts: new Date().toLocaleTimeString(),
        action: 'replay',
        oldJti: oldJti?.slice(0, 8),
        status: 'success',
        detail: '⚠️ 异常：旧 token 不该成功',
      });
      message.warning('⚠️ 不应该成功！后端可能有 bug');
    } catch (e: any) {
      addLog({
        ts: new Date().toLocaleTimeString(),
        action: 'replay',
        oldJti: oldJti?.slice(0, 8),
        status: 'fail',
        detail: e?.response?.data?.detail,
      });
      message.success(`✅ 重放被拒绝：${e?.response?.data?.detail ?? '已失效'}`);
    } finally {
      setReplaying(false);
    }
  };

  const parsedAccess = accessToken ? parseJwt(accessToken) : null;
  const parsedRefresh = refreshToken ? parseJwt(refreshToken) : null;
  const parsedPrev = prevRefresh ? parseJwt(prevRefresh) : null;

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        message="当前登录态"
        description={
          <div>
            用户: <Text strong>{user?.username}</Text> · 角色:{' '}
            {user?.roles.map((r) => (
              <Tag key={r} color={r === 'admin' ? 'gold' : 'blue'}>
                {r}
              </Tag>
            ))}{' '}
            · 权限: {user?.permissions.map((p) => <Tag key={p}>{p}</Tag>)}
          </div>
        }
      />

      <Card title="🔍 解析当前 access / refresh token" size="small">
        <Descriptions column={1} bordered size="small">
          <Descriptions.Item label="access payload">
            <pre style={{ margin: 0, fontSize: 12 }}>{JSON.stringify(parsedAccess, null, 2)}</pre>
          </Descriptions.Item>
          <Descriptions.Item label={<span>refresh payload <Tag color="green" style={{ marginLeft: 4 }}>当前</Tag></span>}>
            <pre style={{ margin: 0, fontSize: 12 }}>{JSON.stringify(parsedRefresh, null, 2)}</pre>
          </Descriptions.Item>
          {parsedPrev && (
            <Descriptions.Item label={<span>上一个 refresh <Tag color="red" style={{ marginLeft: 4 }}>已作废</Tag></span>}>
              <pre style={{ margin: 0, fontSize: 12 }}>{JSON.stringify(parsedPrev, null, 2)}</pre>
            </Descriptions.Item>
          )}
        </Descriptions>
        <Divider />
        <Space wrap>
          <Button type="primary" loading={refreshing} onClick={manualRefresh}>
            ① 手动触发 refresh 旋转
          </Button>
          <Button danger loading={replaying} disabled={!prevRefresh} onClick={replayOldRefresh}>
            ② 用旧 refresh 重试 (模拟重放攻击)
          </Button>
          <Button onClick={clear}>清除本地 token</Button>
        </Space>
        <Paragraph type="secondary" style={{ marginTop: 12, fontSize: 12, marginBottom: 0 }}>
          <b>演示流程</b>：点 ① 旋转一次 → refresh 的 <code>jti</code> 变了 → 再点 ② 用旧 refresh 重试 →
          后端返回 <Tag color="red">401 refresh 已失效</Tag>。这就是「旋转防重放」的安全保证。
          <br />
          可以反复点 ① 多次，每次都把当前 refresh 旋转成新的；点 ② 会拿当时保存的旧 refresh 去重放，永远失败。
        </Paragraph>
      </Card>

      {logs.length > 0 && (
        <Card title="📜 旋转日志" size="small">
          <Timeline
            items={logs.map((log) => ({
              color: log.status === 'success' ? 'green' : 'red',
              children: (
                <Space direction="vertical" size={0}>
                  <Space>
                    <Text type="secondary" style={{ fontSize: 11 }}>{log.ts}</Text>
                    <Tag color={log.action === 'rotate' ? 'blue' : 'orange'}>
                      {log.action === 'rotate' ? '旋转' : '重放'}
                    </Tag>
                    <Tag color={log.status === 'success' ? 'green' : 'red'}>
                      {log.status === 'success' ? '✅ 成功' : '❌ 失败'}
                    </Tag>
                  </Space>
                  <Text style={{ fontSize: 12 }}>
                    {log.action === 'rotate' && log.status === 'success' && (
                      <>旧 jti <code>{log.oldJti}…</code> 已删除，新 jti <code>{log.newJti}…</code> 已写入白名单</>
                    )}
                    {log.action === 'replay' && log.status === 'fail' && (
                      <>用旧 jti <code>{log.oldJti}…</code> 重试 → {log.detail}</>
                    )}
                    {log.action === 'rotate' && log.status === 'fail' && (
                      <>jti <code>{log.oldJti}…</code> 旋转失败：{log.detail}</>
                    )}
                  </Text>
                </Space>
              ),
            }))}
          />
        </Card>
      )}

      <Card title="🎯 接口权限探针 (按当前账号实际权限拨号)" size="small">
        <Table
          size="small"
          pagination={false}
          rowKey="code"
          dataSource={PROBE_APIS}
          columns={[
            { title: '接口', dataIndex: 'label', key: 'label' },
            {
              title: '当前账号有权限?',
              key: 'has',
              render: (_, r) => (user?.permissions.includes(r.code) ? <Tag color="green">是</Tag> : <Tag color="red">否</Tag>),
            },
            {
              title: '操作',
              key: 'op',
              render: (_, r) => (
                <Button size="small" onClick={() => probe(r.code, r.method, r.url)}>
                  调用
                </Button>
              ),
            },
            {
              title: '结果',
              key: 'res',
              render: (_, r) => {
                const v = results[r.code];
                if (!v) return <Text type="secondary">未调用</Text>;
                const color = v.status === 200 ? 'green' : v.status === 403 ? 'orange' : v.status === 401 ? 'red' : 'default';
                return (
                  <Space direction="vertical" size={0}>
                    <Tag color={color}>HTTP {v.status}</Tag>
                    <Text style={{ fontSize: 11 }} type="secondary" copyable>
                      {v.body}
                    </Text>
                  </Space>
                );
              },
            },
          ]}
        />
        <Paragraph type="secondary" style={{ marginTop: 12, fontSize: 12, marginBottom: 0 }}>
          🟢 200 = 通过 · 🟠 403 = 被权限依赖拦截 (<code>require_permission</code>) · 🔴 401 = 未登录或 token 失效
        </Paragraph>
      </Card>
    </Space>
  );
}

function parseJwt(token: string): Record<string, unknown> | null {
  try {
    const payload = token.split('.')[1];
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}

export default function AuthDemo() {
  return <SceneShell title="JWT + RBAC 鉴权" demo={<Demo />} doc={doc} steps={steps} />;
}
