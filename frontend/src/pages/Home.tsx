import { Col, Row, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import {
  ThunderboltOutlined,
  MessageOutlined,
  SafetyCertificateOutlined,
  AppstoreOutlined,
  DashboardOutlined,
  ControlOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  BellOutlined,
  ArrowRightOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/store/auth';

const { Text } = Typography;

interface Scene {
  path: string;
  title: string;
  icon: React.ReactNode;
  color: string;
  bg: string;
  tagline: string;
  highlights: string[];
  permission?: string;
}

const SCENES: Scene[] = [
  {
    path: '/auth-demo',
    title: 'JWT + RBAC 鉴权',
    icon: <SafetyCertificateOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: '双 token · 角色菜单 · 接口守卫',
    highlights: ['access / refresh 双 token', 'refresh 旋转 + Redis 白名单', '细粒度权限码 + 路由守卫'],
  },
  {
    path: '/seckill',
    title: '限时秒杀',
    icon: <ThunderboltOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: 'Redis 原子扣减 · Stream 削峰',
    highlights: ['WATCH/MULTI 原子防超卖', 'Redis Stream 异步落库', '失败原因分级返回'],
    permission: 'seckill:join',
  },
  {
    path: '/chat',
    title: '实时聊天',
    icon: <MessageOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: 'WebSocket · Pub/Sub 跨进程广播',
    highlights: ['心跳保活 + 断线重连', '跨进程消息分发', '离线消息持久化'],
    permission: 'chat:send',
  },
  {
    path: '/lowcode',
    title: '低代码表单',
    icon: <AppstoreOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: 'Schema 驱动 UI · 拖拽生成',
    highlights: ['@dnd-kit 拖拽排序', '属性面板实时编辑', 'JSON Schema 持久化'],
    permission: 'lowcode:edit',
  },
  {
    path: '/dashboard',
    title: '数据大屏',
    icon: <DashboardOutlined />,
    color: '#d97706',
    bg: '#fffbeb',
    tagline: 'ECharts 多图 · SSE 实时推送',
    highlights: ['1920×1080 scale 自适应', 'SSE 每秒数据推送', '6 面板 ECharts 联动'],
    permission: 'dashboard:view',
  },
  {
    path: '/ratelimit',
    title: '分布式限流',
    icon: <ControlOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: '固定窗口 · 滑动窗口 · 令牌桶',
    highlights: ['三种算法可视化对比', 'Redis Sorted Set 滑动窗口', '令牌桶 burst 演示'],
  },
  {
    path: '/upload',
    title: '文件上传',
    icon: <CloudUploadOutlined />,
    color: '#16a34a',
    bg: '#f0fdf4',
    tagline: '分片上传 · 断点续传 · MD5 秒传',
    highlights: ['分片 MD5 完整性校验', '断点续传进度恢复', '相同文件秒传去重'],
  },
  {
    path: '/cache',
    title: '缓存设计',
    icon: <DatabaseOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: '穿透 · 击穿 · 雪崩 — 三大经典问题',
    highlights: ['空值缓存防穿透', '互斥锁防击穿', 'TTL 抖动防雪崩'],
  },
  {
    path: '/notification',
    title: '消息通知中心',
    icon: <BellOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: '站内信 · 未读红点 · SSE 实时推送',
    highlights: ['Redis HASH O(1) 未读计数', 'SSE 实时推送铃铛', '多标签页同步'],
  },
];

export default function Home() {
  const navigate = useNavigate();
  const { user } = useAuthStore();

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      {/* Hero 区 */}
      <div className="home-hero">
        <h1>你好，{user?.display_name || user?.username} 👋</h1>
        <p>
          本 Demo 涵盖 <b style={{ color: '#fff' }}>9 个</b> 面试常见复杂场景，每个场景均有
          可交互 Demo + 原理讲解 + 错误案例 + 性能基准 + 面试追问。
        </p>
        <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {user?.permissions.map((p) => (
            <Tag key={p} color="purple" style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', fontSize: 11 }}>
              {p}
            </Tag>
          ))}
        </div>
      </div>

      {/* 场景网格 */}
      <div style={{ padding: '28px 32px' }}>
        <Row gutter={[20, 20]}>
          {SCENES.map((s) => {
            const accessible = !s.permission || user?.permissions.includes(s.permission);
            return (
              <Col key={s.path} xs={24} sm={12} xl={8}>
                <div
                  className={`scene-card ${accessible ? '' : 'disabled'}`}
                  style={{
                    background: '#fff',
                    border: '1px solid #e5e7eb',
                    borderRadius: 12,
                    padding: 20,
                    transition: 'transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease',
                    cursor: accessible ? 'pointer' : 'not-allowed',
                    opacity: accessible ? 1 : 0.5,
                  }}
                  onClick={() => accessible && navigate(s.path)}
                  onMouseEnter={(e) => {
                    if (!accessible) return;
                    const el = e.currentTarget;
                    el.style.transform = 'translateY(-4px)';
                    el.style.boxShadow = '0 12px 32px rgba(79, 70, 229, 0.12)';
                    el.style.borderColor = '#a5b4fc';
                  }}
                  onMouseLeave={(e) => {
                    const el = e.currentTarget;
                    el.style.transform = '';
                    el.style.boxShadow = '';
                    el.style.borderColor = '#e5e7eb';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div
                      className="scene-card-icon"
                      style={{ background: s.bg, color: s.color }}
                    >
                      {s.icon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span className="scene-card-title">{s.title}</span>
                        {!accessible
                          ? <Tag color="default" style={{ fontSize: 10, margin: 0 }}>无权限</Tag>
                          : <ArrowRightOutlined style={{ color: '#9ca3af', fontSize: 12 }} />
                        }
                      </div>
                      <div className="scene-card-tagline">{s.tagline}</div>
                    </div>
                  </div>

                  <ul className="scene-card-highlights" style={{ color: s.color }}>
                    {s.highlights.map((h) => (
                      <li key={h} style={{ color: '#4b5563' }}>
                        <span style={{ width: 5, height: 5, borderRadius: '50%', background: s.color, opacity: 0.5, flexShrink: 0, display: 'inline-block' }} />
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
              </Col>
            );
          })}
        </Row>

        <div style={{ marginTop: 32, padding: '16px 20px', background: '#f8fafc', borderRadius: 10, border: '1px solid #e5e7eb' }}>
          <Text type="secondary" style={{ fontSize: 13 }}>
            💡 <b>使用提示</b>：每个场景页有「Demo 演示」「原理讲解」「面试追问」三个 Tab。建议先跑 Demo，再切原理讲解边演示边讲。
          </Text>
        </div>
      </div>
    </div>
  );
}
