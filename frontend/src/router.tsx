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

const Loading = () => (
  <div style={{ padding: 60, textAlign: 'center' }}>
    <Spin size="large" />
  </div>
);

function RequirePermission({ code, children }: { code: string; children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return null;
  if (!user.permissions.includes(code)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Home /> },
      { path: 'auth-demo', element: <AuthDemo /> },
      {
        path: 'seckill',
        element: <RequirePermission code="seckill:join"><SeckillPage /></RequirePermission>,
      },
      {
        path: 'chat',
        element: <RequirePermission code="chat:send"><ChatPage /></RequirePermission>,
      },
      {
        path: 'lowcode',
        element: <RequirePermission code="lowcode:edit"><LowcodePage /></RequirePermission>,
      },
      {
        path: 'dashboard',
        element: <RequirePermission code="dashboard:view"><DashboardPage /></RequirePermission>,
      },
      {
        path: 'ratelimit',
        element: (
          <Suspense fallback={<Loading />}>
            <RatelimitPage />
          </Suspense>
        ),
      },
      {
        path: 'upload',
        element: (
          <Suspense fallback={<Loading />}>
            <UploadPage />
          </Suspense>
        ),
      },
      { path: 'cache', element: <CachePage /> },
      { path: 'notification', element: <NotificationPage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
