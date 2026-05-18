import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Col, Row, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { ThunderboltOutlined, MessageOutlined, SafetyCertificateOutlined, AppstoreOutlined, DashboardOutlined, ControlOutlined, CloudUploadOutlined, DatabaseOutlined, BellOutlined, ArrowRightOutlined, } from '@ant-design/icons';
import { useAuthStore } from '@/store/auth';
const { Text } = Typography;
const SCENES = [
    {
        path: '/auth-demo',
        title: 'JWT + RBAC 鉴权',
        icon: _jsx(SafetyCertificateOutlined, {}),
        color: '#0891b2',
        bg: '#ecfeff',
        tagline: '双 token · 角色菜单 · 接口守卫',
        highlights: ['access / refresh 双 token', 'refresh 旋转 + Redis 白名单', '细粒度权限码 + 路由守卫'],
    },
    {
        path: '/seckill',
        title: '限时秒杀',
        icon: _jsx(ThunderboltOutlined, {}),
        color: '#dc2626',
        bg: '#fff1f2',
        tagline: 'Redis 原子扣减 · Stream 削峰',
        highlights: ['WATCH/MULTI 原子防超卖', 'Redis Stream 异步落库', '失败原因分级返回'],
        permission: 'seckill:join',
    },
    {
        path: '/chat',
        title: '实时聊天',
        icon: _jsx(MessageOutlined, {}),
        color: '#059669',
        bg: '#f0fdf4',
        tagline: 'WebSocket · Pub/Sub 跨进程广播',
        highlights: ['心跳保活 + 断线重连', '跨进程消息分发', '离线消息持久化'],
        permission: 'chat:send',
    },
    {
        path: '/lowcode',
        title: '低代码表单',
        icon: _jsx(AppstoreOutlined, {}),
        color: '#7c3aed',
        bg: '#f5f3ff',
        tagline: 'Schema 驱动 UI · 拖拽生成',
        highlights: ['@dnd-kit 拖拽排序', '属性面板实时编辑', 'JSON Schema 持久化'],
        permission: 'lowcode:edit',
    },
    {
        path: '/dashboard',
        title: '数据大屏',
        icon: _jsx(DashboardOutlined, {}),
        color: '#d97706',
        bg: '#fffbeb',
        tagline: 'ECharts 多图 · SSE 实时推送',
        highlights: ['1920×1080 scale 自适应', 'SSE 每秒数据推送', '6 面板 ECharts 联动'],
        permission: 'dashboard:view',
    },
    {
        path: '/ratelimit',
        title: '分布式限流',
        icon: _jsx(ControlOutlined, {}),
        color: '#0891b2',
        bg: '#ecfeff',
        tagline: '固定窗口 · 滑动窗口 · 令牌桶',
        highlights: ['三种算法可视化对比', 'Redis Sorted Set 滑动窗口', '令牌桶 burst 演示'],
    },
    {
        path: '/upload',
        title: '文件上传',
        icon: _jsx(CloudUploadOutlined, {}),
        color: '#16a34a',
        bg: '#f0fdf4',
        tagline: '分片上传 · 断点续传 · MD5 秒传',
        highlights: ['分片 MD5 完整性校验', '断点续传进度恢复', '相同文件秒传去重'],
    },
    {
        path: '/cache',
        title: '缓存设计',
        icon: _jsx(DatabaseOutlined, {}),
        color: '#dc2626',
        bg: '#fff1f2',
        tagline: '穿透 · 击穿 · 雪崩 — 三大经典问题',
        highlights: ['空值缓存防穿透', '互斥锁防击穿', 'TTL 抖动防雪崩'],
    },
    {
        path: '/notification',
        title: '消息通知中心',
        icon: _jsx(BellOutlined, {}),
        color: '#7c3aed',
        bg: '#f5f3ff',
        tagline: '站内信 · 未读红点 · SSE 实时推送',
        highlights: ['Redis HASH O(1) 未读计数', 'SSE 实时推送铃铛', '多标签页同步'],
    },
];
export default function Home() {
    const navigate = useNavigate();
    const { user } = useAuthStore();
    return (_jsxs("div", { style: { height: '100%', overflowY: 'auto' }, children: [_jsxs("div", { className: "home-hero", children: [_jsxs("h1", { children: ["\u4F60\u597D\uFF0C", user?.display_name || user?.username, " \uD83D\uDC4B"] }), _jsxs("p", { children: ["\u672C Demo \u6DB5\u76D6 ", _jsx("b", { style: { color: '#fff' }, children: "9 \u4E2A" }), " \u9762\u8BD5\u5E38\u89C1\u590D\u6742\u573A\u666F\uFF0C\u6BCF\u4E2A\u573A\u666F\u5747\u6709 \u53EF\u4EA4\u4E92 Demo + \u539F\u7406\u8BB2\u89E3 + \u9519\u8BEF\u6848\u4F8B + \u6027\u80FD\u57FA\u51C6 + \u9762\u8BD5\u8FFD\u95EE\u3002"] }), _jsx("div", { style: { marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }, children: user?.permissions.map((p) => (_jsx(Tag, { color: "purple", style: { background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', fontSize: 11 }, children: p }, p))) })] }), _jsxs("div", { style: { padding: '28px 32px' }, children: [_jsx(Row, { gutter: [20, 20], children: SCENES.map((s) => {
                            const accessible = !s.permission || user?.permissions.includes(s.permission);
                            return (_jsx(Col, { xs: 24, sm: 12, xl: 8, children: _jsxs("div", { className: `scene-card ${accessible ? '' : 'disabled'}`, style: {
                                        background: '#fff',
                                        border: '1px solid #e5e7eb',
                                        borderRadius: 12,
                                        padding: 20,
                                        transition: 'transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease',
                                        cursor: accessible ? 'pointer' : 'not-allowed',
                                        opacity: accessible ? 1 : 0.5,
                                    }, onClick: () => accessible && navigate(s.path), onMouseEnter: (e) => {
                                        if (!accessible)
                                            return;
                                        const el = e.currentTarget;
                                        el.style.transform = 'translateY(-4px)';
                                        el.style.boxShadow = '0 12px 32px rgba(79, 70, 229, 0.12)';
                                        el.style.borderColor = '#a5b4fc';
                                    }, onMouseLeave: (e) => {
                                        const el = e.currentTarget;
                                        el.style.transform = '';
                                        el.style.boxShadow = '';
                                        el.style.borderColor = '#e5e7eb';
                                    }, children: [_jsxs("div", { style: { display: 'flex', alignItems: 'flex-start', gap: 12 }, children: [_jsx("div", { className: "scene-card-icon", style: { background: s.bg, color: s.color }, children: s.icon }), _jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsxs("div", { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, children: [_jsx("span", { className: "scene-card-title", children: s.title }), !accessible
                                                                    ? _jsx(Tag, { color: "default", style: { fontSize: 10, margin: 0 }, children: "\u65E0\u6743\u9650" })
                                                                    : _jsx(ArrowRightOutlined, { style: { color: '#9ca3af', fontSize: 12 } })] }), _jsx("div", { className: "scene-card-tagline", children: s.tagline })] })] }), _jsx("ul", { className: "scene-card-highlights", style: { color: s.color }, children: s.highlights.map((h) => (_jsxs("li", { style: { color: '#4b5563' }, children: [_jsx("span", { style: { width: 5, height: 5, borderRadius: '50%', background: s.color, opacity: 0.5, flexShrink: 0, display: 'inline-block' } }), h] }, h))) })] }) }, s.path));
                        }) }), _jsx("div", { style: { marginTop: 32, padding: '16px 20px', background: '#f8fafc', borderRadius: 10, border: '1px solid #e5e7eb' }, children: _jsxs(Text, { type: "secondary", style: { fontSize: 13 }, children: ["\uD83D\uDCA1 ", _jsx("b", { children: "\u4F7F\u7528\u63D0\u793A" }), "\uFF1A\u6BCF\u4E2A\u573A\u666F\u9875\u6709\u300CDemo \u6F14\u793A\u300D\u300C\u539F\u7406\u8BB2\u89E3\u300D\u300C\u9762\u8BD5\u8FFD\u95EE\u300D\u4E09\u4E2A Tab\u3002\u5EFA\u8BAE\u5148\u8DD1 Demo\uFF0C\u518D\u5207\u539F\u7406\u8BB2\u89E3\u8FB9\u6F14\u793A\u8FB9\u8BB2\u3002"] }) })] })] }));
}
