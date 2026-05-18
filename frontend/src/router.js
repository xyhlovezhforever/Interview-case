import { jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { Spin } from 'antd';
import AppLayout from '@/components/Layout';
import Login from '@/pages/Login';
import Home from '@/pages/Home';
import AuthDemo from '@/pages/auth';
import SeckillPage from '@/pages/seckill';
import ChatPage from '@/pages/chat';
import LowcodePage from '@/pages/lowcode';
import DashboardPage from '@/pages/dashboard';
import CachePage from '@/pages/cache';
import NotificationPage from '@/pages/notification';
import { useAuthStore } from '@/store/auth';
// 懒加载（新场景，agent 写完即生效）
const RatelimitPage = lazy(() => import('@/pages/ratelimit'));
const UploadPage = lazy(() => import('@/pages/upload'));
const CollabPage = lazy(() => import('@/pages/collab'));
const WatermarkPage = lazy(() => import('@/pages/watermark'));
const WebRTCPage = lazy(() => import('@/pages/webrtc'));
const ImageEditorPage = lazy(() => import('@/pages/image-editor'));
const Loading = () => (_jsx("div", { style: { padding: 60, textAlign: 'center' }, children: _jsx(Spin, { size: "large" }) }));
function RequirePermission({ code, children }) {
    const user = useAuthStore((s) => s.user);
    if (!user)
        return null;
    if (!user.permissions.includes(code))
        return _jsx(Navigate, { to: "/", replace: true });
    return _jsx(_Fragment, { children: children });
}
export const router = createBrowserRouter([
    { path: '/login', element: _jsx(Login, {}) },
    {
        path: '/',
        element: _jsx(AppLayout, {}),
        children: [
            { index: true, element: _jsx(Home, {}) },
            { path: 'auth-demo', element: _jsx(AuthDemo, {}) },
            {
                path: 'seckill',
                element: _jsx(RequirePermission, { code: "seckill:join", children: _jsx(SeckillPage, {}) }),
            },
            {
                path: 'chat',
                element: _jsx(RequirePermission, { code: "chat:send", children: _jsx(ChatPage, {}) }),
            },
            {
                path: 'lowcode',
                element: _jsx(RequirePermission, { code: "lowcode:edit", children: _jsx(LowcodePage, {}) }),
            },
            {
                path: 'dashboard',
                element: _jsx(RequirePermission, { code: "dashboard:view", children: _jsx(DashboardPage, {}) }),
            },
            {
                path: 'ratelimit',
                element: (_jsx(Suspense, { fallback: _jsx(Loading, {}), children: _jsx(RatelimitPage, {}) })),
            },
            {
                path: 'upload',
                element: (_jsx(Suspense, { fallback: _jsx(Loading, {}), children: _jsx(UploadPage, {}) })),
            },
            { path: 'cache', element: _jsx(CachePage, {}) },
            { path: 'notification', element: _jsx(NotificationPage, {}) },
            {
                path: 'collab',
                element: (_jsx(Suspense, { fallback: _jsx(Loading, {}), children: _jsx(CollabPage, {}) })),
            },
            {
                path: 'watermark',
                element: (_jsx(Suspense, { fallback: _jsx(Loading, {}), children: _jsx(WatermarkPage, {}) })),
            },
            {
                path: 'webrtc',
                element: (_jsx(Suspense, { fallback: _jsx(Loading, {}), children: _jsx(WebRTCPage, {}) })),
            },
            {
                path: 'image-editor',
                element: (_jsx(Suspense, { fallback: _jsx(Loading, {}), children: _jsx(ImageEditorPage, {}) })),
            },
            { path: '*', element: _jsx(Navigate, { to: "/", replace: true }) },
        ],
    },
]);
