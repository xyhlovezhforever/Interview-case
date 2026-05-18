import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Layout, Menu, Avatar, Dropdown, Tag } from 'antd';
import { HomeOutlined, ThunderboltOutlined, MessageOutlined, SafetyCertificateOutlined, AppstoreOutlined, DashboardOutlined, LogoutOutlined, UserOutlined, CodeOutlined, ControlOutlined, CloudUploadOutlined, DatabaseOutlined, BellOutlined, TeamOutlined, SafetyOutlined, VideoCameraOutlined, PictureOutlined, } from '@ant-design/icons';
import { Outlet, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { useAuthStore } from '@/store/auth';
import { authApi } from '@/api/auth';
import { useEffect } from 'react';
const { Sider, Content } = Layout;
const MENU = [
    { key: '/', label: '首页', icon: _jsx(HomeOutlined, {}) },
    { key: '/auth-demo', label: 'JWT + RBAC 鉴权', icon: _jsx(SafetyCertificateOutlined, {}) },
    { key: '/seckill', label: '限时秒杀', icon: _jsx(ThunderboltOutlined, {}), permission: 'seckill:join' },
    { key: '/chat', label: '实时聊天', icon: _jsx(MessageOutlined, {}), permission: 'chat:send' },
    { key: '/lowcode', label: '低代码表单', icon: _jsx(AppstoreOutlined, {}), permission: 'lowcode:edit' },
    { key: '/dashboard', label: '数据大屏', icon: _jsx(DashboardOutlined, {}), permission: 'dashboard:view' },
    { key: '/ratelimit', label: '分布式限流', icon: _jsx(ControlOutlined, {}) },
    { key: '/upload', label: '文件上传', icon: _jsx(CloudUploadOutlined, {}) },
    { key: '/cache', label: '缓存设计', icon: _jsx(DatabaseOutlined, {}) },
    { key: '/notification', label: '消息通知中心', icon: _jsx(BellOutlined, {}) },
    { key: '/collab', label: '协同编辑 (Yjs)', icon: _jsx(TeamOutlined, {}) },
    { key: '/watermark', label: '前端水印', icon: _jsx(SafetyOutlined, {}) },
    { key: '/webrtc', label: 'WebRTC 视频通话', icon: _jsx(VideoCameraOutlined, {}) },
    { key: '/image-editor', label: 'Canvas 图片编辑', icon: _jsx(PictureOutlined, {}) },
];
const ROUTE_LABELS = {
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
        return _jsx(Navigate, { to: "/login", replace: true, state: { from: location.pathname } });
    }
    const items = MENU.filter((m) => !m.permission || user?.permissions.includes(m.permission)).map((m) => ({
        key: m.key,
        icon: m.icon,
        label: m.label,
    }));
    const handleLogout = async () => {
        if (refreshToken) {
            try {
                await authApi.logout(refreshToken);
            }
            catch { /* ignore */ }
        }
        clear();
        navigate('/login', { replace: true });
    };
    const currentLabel = ROUTE_LABELS[location.pathname] ?? '';
    return (_jsxs(Layout, { style: { height: '100vh' }, children: [_jsxs(Sider, { width: 220, theme: "light", style: { borderRight: '1px solid #f0f0f0', display: 'flex', flexDirection: 'column' }, children: [_jsxs("div", { className: "sider-logo", children: [_jsx("div", { className: "sider-logo-icon", children: _jsx(CodeOutlined, { style: { color: '#fff' } }) }), _jsxs("div", { children: [_jsx("div", { className: "sider-logo-text", children: "\u5B9E\u6218\u6848\u4F8B" }), _jsx("div", { className: "sider-logo-sub", children: "FastAPI + React" })] })] }), _jsx(Menu, { mode: "inline", selectedKeys: [location.pathname], items: items, onClick: ({ key }) => navigate(key), style: { borderRight: 0, paddingTop: 8 } })] }), _jsxs(Layout, { style: { overflow: 'hidden' }, children: [_jsxs("div", { className: "app-header", children: [_jsx("span", { className: "app-header-breadcrumb", children: currentLabel }), _jsx(Dropdown, { menu: {
                                    items: [
                                        {
                                            key: 'logout',
                                            label: '退出登录',
                                            icon: _jsx(LogoutOutlined, { style: { color: '#ef4444' } }),
                                            onClick: handleLogout,
                                            danger: true,
                                        },
                                    ],
                                }, children: _jsxs("div", { className: "app-header-user", children: [_jsx(Avatar, { size: 30, icon: _jsx(UserOutlined, {}), style: { background: user?.roles.includes('admin') ? '#4f46e5' : '#10b981' } }), _jsx("span", { style: { fontSize: 13, color: '#374151', fontWeight: 500 }, children: user?.display_name || user?.username }), user?.roles.map((r) => (_jsx(Tag, { color: r === 'admin' ? 'purple' : 'cyan', style: { margin: 0, fontSize: 11 }, children: r }, r)))] }) })] }), _jsx(Content, { className: "app-content", children: _jsx(Outlet, {}) })] })] }));
}
