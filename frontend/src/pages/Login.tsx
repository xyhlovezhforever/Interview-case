import { Card, Form, Input, Button, message, Tabs, Space, Typography, Divider } from 'antd';
import { UserOutlined, LockOutlined, SmileOutlined } from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { authApi } from '@/api/auth';
import { useAuthStore } from '@/store/auth';

const { Text } = Typography;

const QUICK = [
  { label: 'admin', username: 'admin', password: 'admin', color: '#7c3aed', desc: '全部权限' },
  { label: 'user', username: 'user', password: 'user', color: '#0891b2', desc: '基础权限' },
];

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setTokens, setUser } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'login' | 'register'>('login');

  const handleSubmit = async (values: { username: string; password: string; display_name?: string }) => {
    setLoading(true);
    try {
      const data =
        tab === 'login'
          ? await authApi.login(values.username, values.password)
          : await authApi.register(values.username, values.password, values.display_name);
      setTokens(data.access_token, data.refresh_token);
      const me = await authApi.me();
      setUser(me);
      const from = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(from, { replace: true });
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '操作失败');
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = (username: string, password: string) => {
    setTab('login');
    handleSubmit({ username, password });
  };

  return (
    <div className="login-wrap">
      <Card
        className="login-card"
        title={
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 28, marginBottom: 6 }}>🚀</div>
            <div style={{ color: '#fff', fontWeight: 700, fontSize: 17 }}>实战案例</div>
            <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: 400, marginTop: 4 }}>
              FastAPI + React 全栈复杂场景
            </div>
          </div>
        }
        styles={{ body: { padding: '24px 28px' } }}
      >
        <Tabs
          activeKey={tab}
          onChange={(k) => setTab(k as 'login' | 'register')}
          centered
          items={[
            { key: 'login', label: '登录' },
            { key: 'register', label: '注册账号' },
          ]}
          style={{ marginBottom: 4 }}
        />

        <Form layout="vertical" onFinish={handleSubmit} autoComplete="off">
          <Form.Item name="username" rules={[{ required: true, min: 2, message: '用户名至少 2 位' }]}>
            <Input prefix={<UserOutlined style={{ color: '#9ca3af' }} />} placeholder="用户名" size="large" />
          </Form.Item>
          <Form.Item name="password" rules={[{ required: true, min: 2, message: '密码至少 2 位' }]}>
            <Input.Password prefix={<LockOutlined style={{ color: '#9ca3af' }} />} placeholder="密码" size="large" />
          </Form.Item>
          {tab === 'register' && (
            <Form.Item name="display_name">
              <Input prefix={<SmileOutlined style={{ color: '#9ca3af' }} />} placeholder="昵称（可选）" size="large" />
            </Form.Item>
          )}
          <Form.Item style={{ marginBottom: 8 }}>
            <Button
              type="primary"
              htmlType="submit"
              loading={loading}
              block
              size="large"
              style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)', border: 'none', borderRadius: 8, height: 44 }}
            >
              {tab === 'login' ? '登 录' : '注册并登录'}
            </Button>
          </Form.Item>
        </Form>

        <Divider style={{ margin: '12px 0', color: '#9ca3af', fontSize: 12 }}>演示账号一键登录</Divider>

        <div className="login-quick-btn">
          {QUICK.map((q) => (
            <Button
              key={q.username}
              size="small"
              onClick={() => quickLogin(q.username, q.password)}
              style={{ borderColor: q.color, color: q.color, borderRadius: 20 }}
            >
              {q.label}
              <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>({q.desc})</Text>
            </Button>
          ))}
        </div>
      </Card>
    </div>
  );
}
