import { Layout, Menu, Avatar, Dropdown, Space, Tag } from 'antd';
import {
  HomeOutlined,
  ThunderboltOutlined,
  MessageOutlined,
  SafetyCertificateOutlined,
  AppstoreOutlined,
  DashboardOutlined,
  LogoutOutlined,
  UserOutlined,
  CodeOutlined,
  ControlOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  BellOutlined,
  TeamOutlined,
  SafetyOutlined,
  VideoCameraOutlined,
  PictureOutlined,
  SearchOutlined,
  UnorderedListOutlined,
  ScheduleOutlined,
  LikeOutlined,
  VerticalAlignBottomOutlined,
  LinkOutlined,
  FormOutlined,
  ShoppingCartOutlined,
  BranchesOutlined,
  ImportOutlined,
  BarChartOutlined,
  LockFilled,
  FunnelPlotOutlined,
  KeyOutlined,
  CompassOutlined,
  BlockOutlined,
  DiffOutlined,
  GlobalOutlined,
  BoxPlotOutlined,
  StarOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { useAuthStore } from '@/store/auth';
import { authApi } from '@/api/auth';
import { useEffect } from 'react';

const { Sider, Content } = Layout;

interface MenuConfig {
  key: string;
  label: string;
  icon: React.ReactNode;
  permission?: string;
}

const MENU: MenuConfig[] = [
  { key: '/', label: '首页', icon: <HomeOutlined /> },
  { key: '/auth-demo', label: 'JWT + RBAC 鉴权', icon: <SafetyCertificateOutlined /> },
  { key: '/seckill', label: '限时秒杀', icon: <ThunderboltOutlined />, permission: 'seckill:join' },
  { key: '/chat', label: '实时聊天', icon: <MessageOutlined />, permission: 'chat:send' },
  { key: '/lowcode', label: '低代码表单', icon: <AppstoreOutlined />, permission: 'lowcode:edit' },
  { key: '/dashboard', label: '数据大屏', icon: <DashboardOutlined />, permission: 'dashboard:view' },
  { key: '/ratelimit', label: '分布式限流', icon: <ControlOutlined /> },
  { key: '/upload', label: '文件上传', icon: <CloudUploadOutlined /> },
  { key: '/cache', label: '缓存设计', icon: <DatabaseOutlined /> },
  { key: '/notification', label: '消息通知中心', icon: <BellOutlined /> },
  { key: '/collab', label: '协同编辑 (Yjs)', icon: <TeamOutlined /> },
  { key: '/watermark', label: '前端水印', icon: <SafetyOutlined /> },
  { key: '/webrtc', label: 'WebRTC 视频通话', icon: <VideoCameraOutlined /> },
  { key: '/image-editor', label: 'Canvas 图片编辑', icon: <PictureOutlined /> },
  { key: '/search', label: '搜索自动补全', icon: <SearchOutlined /> },
  { key: '/virtuallist', label: '虚拟列表（百万行）', icon: <UnorderedListOutlined /> },
  { key: '/taskqueue', label: '分布式任务队列', icon: <ScheduleOutlined /> },
  { key: '/optimistic', label: '乐观更新', icon: <LikeOutlined /> },
  { key: '/infinitescroll', label: '无限滚动', icon: <VerticalAlignBottomOutlined /> },
  { key: '/shortlink', label: '短链接系统', icon: <LinkOutlined /> },
  { key: '/idempotent', label: '表单防重复提交', icon: <FormOutlined /> },
  { key: '/cart', label: '电商购物车', icon: <ShoppingCartOutlined /> },
  { key: '/dynmenu', label: '动态菜单权限', icon: <BranchesOutlined /> },
  { key: '/dataio', label: '数据导入导出', icon: <ImportOutlined /> },
  { key: '/uvcount', label: 'UV/PV 统计', icon: <BarChartOutlined /> },
  { key: '/distlock', label: '分布式锁', icon: <LockFilled /> },
  { key: '/mq', label: '消息队列削峰', icon: <FunnelPlotOutlined /> },
  { key: '/pwdsecurity', label: '密码安全防护', icon: <KeyOutlined /> },
  { key: '/geo', label: '地理位置（附近）', icon: <CompassOutlined /> },
  { key: '/skeleton', label: '骨架屏+懒加载', icon: <BlockOutlined /> },
  { key: '/diffview', label: 'Diff 对比查看器', icon: <DiffOutlined /> },
  { key: '/leafletmap', label: 'Leaflet 地图', icon: <GlobalOutlined /> },
  { key: '/threegeo', label: 'Three.js 几何体', icon: <BoxPlotOutlined /> },
  { key: '/particlesys', label: 'Three.js 粒子系统', icon: <StarOutlined /> },
];

const ROUTE_LABELS: Record<string, string> = {
  '/': '首页',
  '/auth-demo': 'JWT + RBAC 鉴权',
  '/seckill': '限时秒杀',
  '/chat': '实时聊天',
  '/lowcode': '低代码表单',
  '/dashboard': '数据大屏',
  '/ratelimit': '分布式限流',
  '/upload': '文件上传',
  '/cache': '缓存设计',
  '/notification': '消息通知中心',
  '/collab': '协同编辑 (Yjs)',
  '/watermark': '前端水印',
  '/webrtc': 'WebRTC 视频通话',
  '/image-editor': 'Canvas 图片编辑',
  '/search': '搜索自动补全',
  '/virtuallist': '虚拟列表（百万行）',
  '/taskqueue': '分布式任务队列',
  '/optimistic': '乐观更新',
  '/infinitescroll': '无限滚动',
  '/shortlink': '短链接系统',
  '/idempotent': '表单防重复提交',
  '/cart': '电商购物车',
  '/dynmenu': '动态菜单权限',
  '/dataio': '数据导入导出',
  '/uvcount': 'UV/PV 统计',
  '/distlock': '分布式锁',
  '/mq': '消息队列削峰',
  '/pwdsecurity': '密码安全防护',
  '/geo': '地理位置（附近）',
  '/skeleton': '骨架屏+懒加载',
  '/diffview': 'Diff 对比查看器',
  '/leafletmap': 'Leaflet 地图',
  '/threegeo': 'Three.js 几何体',
  '/particlesys': 'Three.js 粒子系统',
};

export default function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, accessToken, refreshToken, clear, setUser } = useAuthStore();

  useEffect(() => {
    if (accessToken && !user) {
      authApi.me().then(setUser).catch(() => clear());
    }
  }, [accessToken, user, setUser, clear]);

  if (!accessToken) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  const items = MENU.filter((m) => !m.permission || user?.permissions.includes(m.permission)).map((m) => ({
    key: m.key,
    icon: m.icon,
    label: m.label,
  }));

  const handleLogout = async () => {
    if (refreshToken) {
      try { await authApi.logout(refreshToken); } catch { /* ignore */ }
    }
    clear();
    navigate('/login', { replace: true });
  };

  const currentLabel = ROUTE_LABELS[location.pathname] ?? '';

  return (
    <Layout style={{ height: '100vh' }}>
      {/* ── Sider ── */}
      <Sider width={220} theme="light" style={{ borderRight: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column' }}>
        <div className="sider-logo">
          <div className="sider-logo-icon">
            <CodeOutlined style={{ color: '#fff' }} />
          </div>
          <div>
            <div className="sider-logo-text">实战案例</div>
            <div className="sider-logo-sub">FastAPI + React</div>
          </div>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          items={items}
          onClick={({ key }) => navigate(key)}
          style={{ borderRight: 0, paddingTop: 8 }}
        />
      </Sider>

      {/* ── Main ── */}
      <Layout style={{ overflow: 'hidden' }}>
        {/* Header */}
        <div className="app-header">
          <span className="app-header-breadcrumb">{currentLabel}</span>
          <Dropdown
            menu={{
              items: [
                {
                  key: 'logout',
                  label: '退出登录',
                  icon: <LogoutOutlined style={{ color: '#ef4444' }} />,
                  onClick: handleLogout,
                  danger: true,
                },
              ],
            }}
          >
            <div className="app-header-user">
              <Avatar
                size={30}
                icon={<UserOutlined />}
                style={{ background: user?.roles.includes('admin') ? '#4f46e5' : '#10b981' }}
              />
              <span style={{ fontSize: 13, color: '#374151', fontWeight: 500 }}>
                {user?.display_name || user?.username}
              </span>
              {user?.roles.map((r) => (
                <Tag key={r} color={r === 'admin' ? 'purple' : 'cyan'} style={{ margin: 0, fontSize: 11 }}>
                  {r}
                </Tag>
              ))}
            </div>
          </Dropdown>
        </div>

        {/* Content */}
        <Content className="app-content">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
