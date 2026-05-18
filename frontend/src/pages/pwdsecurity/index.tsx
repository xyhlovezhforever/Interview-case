import { useEffect, useRef, useState } from 'react';
import {
  Alert, Badge, Button, Card, Col, Form, Input, Progress,
  Row, Space, Tabs, Tag, Timeline, Typography, message,
} from 'antd';
import {
  CheckCircleOutlined, CloseCircleOutlined, EyeInvisibleOutlined,
  EyeOutlined, KeyOutlined, LockOutlined, SafetyOutlined, UserOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text, Paragraph } = Typography;

// ─── 密码强度检测 ─────────────────────────────────────────────────────────────

interface StrengthResult {
  score: number;
  level: string;
  color: string;
  entropy_bits: number;
  length: number;
  has_lower: boolean;
  has_upper: boolean;
  has_digit: boolean;
  has_special: boolean;
  is_common: boolean;
  issues: string[];
  suggestions: (string | null)[];
}

function PasswordStrengthPanel() {
  const [pwd, setPwd] = useState('');
  const [result, setResult] = useState<StrengthResult | null>(null);
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!pwd) { setResult(null); return; }
    timerRef.current = window.setTimeout(async () => {
      const { data } = await client.post<StrengthResult>('/pwdsecurity/strength', { password: pwd });
      setResult(data);
    }, 200);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [pwd]);

  const examples = ['123456', 'password', 'Admin123', 'P@ssw0rd!', 'Tr0ub4dor&3', 'correct-horse-battery-staple'];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="输入任意密码，实时检测强度（基于熵值、字符多样性、常见密码库）" />
      <Input.Password
        size="large"
        value={pwd}
        onChange={e => setPwd(e.target.value)}
        placeholder="输入要检测的密码..."
        prefix={<LockOutlined />}
        visibilityToggle={{ visible, onVisibleChange: setVisible }}
      />
      <Space wrap>
        <Text type="secondary" style={{ fontSize: 12 }}>示例：</Text>
        {examples.map(e => (
          <Button key={e} size="small" onClick={() => setPwd(e)}>{e}</Button>
        ))}
      </Space>

      {result && (
        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            <Card size="small" title="强度评分">
              <Space direction="vertical" style={{ width: '100%' }}>
                <div style={{ textAlign: 'center', padding: '12px 0' }}>
                  <div style={{ fontSize: 40, fontWeight: 800, color: result.color }}>{result.score}/5</div>
                  <Tag color={result.color} style={{ fontSize: 14, padding: '4px 16px', marginTop: 8 }}>{result.level}</Tag>
                </div>
                <Progress percent={result.score * 20} strokeColor={result.color} showInfo={false} />
                <div style={{ fontSize: 12 }}>
                  <Text type="secondary">熵值：</Text>
                  <Text strong>{result.entropy_bits} bits</Text>
                  <Text type="secondary" style={{ marginLeft: 8 }}>（越大越安全，{'>'}60 bits 推荐）</Text>
                </div>
                <Row gutter={8} style={{ marginTop: 8 }}>
                  {[
                    { label: '小写', ok: result.has_lower },
                    { label: '大写', ok: result.has_upper },
                    { label: '数字', ok: result.has_digit },
                    { label: '特殊', ok: result.has_special },
                  ].map(({ label, ok }) => (
                    <Col span={6} key={label}>
                      <div style={{ textAlign: 'center', fontSize: 11 }}>
                        {ok
                          ? <CheckCircleOutlined style={{ color: '#10b981', fontSize: 18 }} />
                          : <CloseCircleOutlined style={{ color: '#d1d5db', fontSize: 18 }} />
                        }
                        <div>{label}</div>
                      </div>
                    </Col>
                  ))}
                </Row>
                {result.is_common && (
                  <Alert type="error" showIcon message="这是常见弱密码，已在拖库数据中出现！" style={{ fontSize: 12 }} />
                )}
              </Space>
            </Card>
          </Col>
          <Col xs={24} md={12}>
            <Card size="small" title="问题与建议">
              {result.issues.length > 0 ? (
                result.issues.map((issue, i) => (
                  <Tag key={i} color="red" style={{ marginBottom: 4, display: 'block' }}>⚠ {issue}</Tag>
                ))
              ) : <Tag color="green">✓ 无明显问题</Tag>}
              {result.suggestions.filter(Boolean).map((s, i) => (
                <div key={i} style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>💡 {s}</div>
              ))}
            </Card>
          </Col>
        </Row>
      )}
    </Space>
  );
}

// ─── 登录防爆破 ───────────────────────────────────────────────────────────────

interface LoginResult {
  success: boolean;
  locked: boolean;
  ttl_remain?: number;
  fail_count?: number;
  remain_attempts?: number;
  message: string;
}

function LoginProtectionPanel() {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('wrong');
  const [loading, setLoading] = useState(false);
  const [log, setLog] = useState<Array<LoginResult & { ts: string }>>([]);

  const tryLogin = async () => {
    setLoading(true);
    try {
      const { data } = await client.post<LoginResult>('/pwdsecurity/login-attempt', { username, password });
      const entry = { ...data, ts: new Date().toLocaleTimeString() };
      setLog(prev => [entry, ...prev].slice(0, 20));
      if (data.success) message.success('登录成功！');
      else if (data.locked) message.error(`账号已锁定 ${data.ttl_remain}s`);
      else message.warning(data.message);
    } finally {
      setLoading(false);
    }
  };

  const unlock = async () => {
    await client.post(`/pwdsecurity/unlock?username=${username}`);
    message.success(`账号 ${username} 已解锁`);
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="连续错误 5 次后账号锁定 5 分钟。正确密码：admin/admin 或 user/user" />
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Card size="small" title="模拟登录">
            <Space direction="vertical" style={{ width: '100%' }}>
              <Input prefix={<UserOutlined />} value={username} onChange={e => setUsername(e.target.value)} placeholder="账号" />
              <Input.Password prefix={<LockOutlined />} value={password} onChange={e => setPassword(e.target.value)} placeholder="密码" onPressEnter={tryLogin} />
              <Space>
                <Button type="primary" loading={loading} onClick={tryLogin}>尝试登录</Button>
                <Button onClick={() => setPassword('wrong')}>填入错误密码</Button>
                <Button onClick={() => setPassword(username)}>填入正确密码</Button>
                <Button danger onClick={unlock}>解锁账号</Button>
              </Space>
            </Space>
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card size="small" title="登录日志">
            <div style={{ maxHeight: 300, overflowY: 'auto' }}>
              <Timeline items={log.map((l, i) => ({
                key: i,
                color: l.success ? 'green' : l.locked ? 'red' : 'orange',
                children: (
                  <Space size={4} wrap>
                    <Text type="secondary" style={{ fontSize: 11 }}>{l.ts}</Text>
                    <Tag color={l.success ? 'green' : l.locked ? 'red' : 'orange'} style={{ fontSize: 11 }}>
                      {l.success ? '成功' : l.locked ? '已锁定' : `失败(${l.fail_count}/5)`}
                    </Tag>
                    <Text style={{ fontSize: 12 }}>{l.message}</Text>
                  </Space>
                ),
              }))} />
            </div>
          </Card>
        </Col>
      </Row>
    </Space>
  );
}

// ─── TOTP ─────────────────────────────────────────────────────────────────────

function TOTPPanel() {
  const [secret, setSecret] = useState('');
  const [currentCode, setCurrentCode] = useState('');
  const [nextRefresh, setNextRefresh] = useState(30);
  const [inputCode, setInputCode] = useState('');
  const [verifyResult, setVerifyResult] = useState<any>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    const t = window.setInterval(() => {
      setNextRefresh(30 - (Math.floor(Date.now() / 1000) % 30));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const generate = async () => {
    setGenerating(true);
    const { data } = await client.post<any>('/pwdsecurity/totp/generate');
    setSecret(data.secret);
    setCurrentCode(data.current_code);
    setGenerating(false);
  };

  const verify = async () => {
    if (!secret) { message.warning('请先生成 secret'); return; }
    const { data } = await client.post<any>('/pwdsecurity/totp/verify', { secret, code: inputCode });
    setVerifyResult(data);
    setCurrentCode(data.current_valid_code);
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="TOTP（基于时间的一次性密码）— Google Authenticator 原理，RFC 6238，每 30 秒更新一次 6 位码" />
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Card size="small" title={<Space><KeyOutlined />生成 TOTP Secret</Space>}>
            <Button type="primary" loading={generating} onClick={generate}>生成新 Secret</Button>
            {secret && (
              <Space direction="vertical" style={{ width: '100%', marginTop: 12 }}>
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>Secret（base32）：</Text>
                  <Text code copyable style={{ fontSize: 11 }}>{secret}</Text>
                </div>
                <div style={{ textAlign: 'center', padding: '16px 0' }}>
                  <div style={{ fontSize: 48, fontWeight: 800, letterSpacing: 8, color: '#4f46e5', fontFamily: 'monospace' }}>
                    {currentCode}
                  </div>
                  <Progress percent={Math.round(nextRefresh / 30 * 100)} showInfo={false}
                    strokeColor={nextRefresh < 8 ? '#ef4444' : '#4f46e5'} style={{ marginTop: 8 }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>{nextRefresh}s 后更新</Text>
                </div>
              </Space>
            )}
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card size="small" title={<Space><SafetyOutlined />验证 TOTP 码</Space>}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <Input value={inputCode} onChange={e => setInputCode(e.target.value)}
                placeholder="输入 6 位验证码" maxLength={6} size="large"
                style={{ textAlign: 'center', fontSize: 24, letterSpacing: 8, fontFamily: 'monospace' }}
                onPressEnter={verify} />
              <Space>
                <Button type="primary" onClick={verify} disabled={!secret}>验证</Button>
                {secret && <Button onClick={() => setInputCode(currentCode)}>自动填入当前码</Button>}
              </Space>
              {verifyResult && (
                <Alert
                  type={verifyResult.valid ? 'success' : 'error'}
                  message={verifyResult.message}
                  showIcon
                  description={`当前有效码：${verifyResult.current_valid_code}，${verifyResult.next_refresh_in}s 后更新`}
                />
              )}
            </Space>
          </Card>
        </Col>
      </Row>
    </Space>
  );
}

function Demo() {
  return (
    <Tabs items={[
      { key: 'strength', label: '🔐 密码强度检测', children: <PasswordStrengthPanel /> },
      { key: 'bruteforce', label: '🛡️ 登录防暴力破解', children: <LoginProtectionPanel /> },
      { key: 'totp', label: '📱 TOTP 二次验证', children: <TOTPPanel /> },
    ]} />
  );
}

export default function PwdSecurityPage() {
  return <SceneShell title="密码安全与登录防护" icon="🔐" demo={<Demo />} doc={doc} steps={steps} />;
}
