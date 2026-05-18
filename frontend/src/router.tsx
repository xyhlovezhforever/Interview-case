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
const SearchPage = lazy(() => import('@/pages/search'));
const VirtualListPage = lazy(() => import('@/pages/virtuallist'));
const TaskQueuePage = lazy(() => import('@/pages/taskqueue'));
const OptimisticPage = lazy(() => import('@/pages/optimistic'));
const InfiniteScrollPage = lazy(() => import('@/pages/infinitescroll'));
const ShortLinkPage = lazy(() => import('@/pages/shortlink'));
const IdempotentPage = lazy(() => import('@/pages/idempotent'));
const CartPage = lazy(() => import('@/pages/cart'));
const DynMenuPage = lazy(() => import('@/pages/dynmenu'));
const DataIOPage = lazy(() => import('@/pages/dataio'));
const UVCountPage = lazy(() => import('@/pages/uvcount'));
const DistLockPage = lazy(() => import('@/pages/distlock'));
const MQPage = lazy(() => import('@/pages/mq'));
const PwdSecurityPage = lazy(() => import('@/pages/pwdsecurity'));
const GeoPage = lazy(() => import('@/pages/geo'));
const SkeletonPage = lazy(() => import('@/pages/skeleton'));
const DiffViewPage = lazy(() => import('@/pages/diffview'));
const LeafletMapPage = lazy(() => import('@/pages/leafletmap'));
const ThreeGeoPage = lazy(() => import('@/pages/threegeo'));
const ParticleSysPage = lazy(() => import('@/pages/particlesys'));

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
      {
        path: 'collab',
        element: (
          <Suspense fallback={<Loading />}>
            <CollabPage />
          </Suspense>
        ),
      },
      {
        path: 'watermark',
        element: (
          <Suspense fallback={<Loading />}>
            <WatermarkPage />
          </Suspense>
        ),
      },
      {
        path: 'webrtc',
        element: (
          <Suspense fallback={<Loading />}>
            <WebRTCPage />
          </Suspense>
        ),
      },
      {
        path: 'image-editor',
        element: (
          <Suspense fallback={<Loading />}>
            <ImageEditorPage />
          </Suspense>
        ),
      },
      {
        path: 'search',
        element: (
          <Suspense fallback={<Loading />}>
            <SearchPage />
          </Suspense>
        ),
      },
      {
        path: 'virtuallist',
        element: (
          <Suspense fallback={<Loading />}>
            <VirtualListPage />
          </Suspense>
        ),
      },
      {
        path: 'taskqueue',
        element: (
          <Suspense fallback={<Loading />}>
            <TaskQueuePage />
          </Suspense>
        ),
      },
      {
        path: 'optimistic',
        element: (
          <Suspense fallback={<Loading />}>
            <OptimisticPage />
          </Suspense>
        ),
      },
      {
        path: 'infinitescroll',
        element: (
          <Suspense fallback={<Loading />}>
            <InfiniteScrollPage />
          </Suspense>
        ),
      },
      {
        path: 'shortlink',
        element: (
          <Suspense fallback={<Loading />}>
            <ShortLinkPage />
          </Suspense>
        ),
      },
      {
        path: 'idempotent',
        element: (
          <Suspense fallback={<Loading />}>
            <IdempotentPage />
          </Suspense>
        ),
      },
      {
        path: 'cart',
        element: (
          <Suspense fallback={<Loading />}>
            <CartPage />
          </Suspense>
        ),
      },
      {
        path: 'dynmenu',
        element: (
          <Suspense fallback={<Loading />}>
            <DynMenuPage />
          </Suspense>
        ),
      },
      {
        path: 'dataio',
        element: (
          <Suspense fallback={<Loading />}>
            <DataIOPage />
          </Suspense>
        ),
      },
      {
        path: 'uvcount',
        element: (
          <Suspense fallback={<Loading />}>
            <UVCountPage />
          </Suspense>
        ),
      },
      {
        path: 'distlock',
        element: (
          <Suspense fallback={<Loading />}>
            <DistLockPage />
          </Suspense>
        ),
      },
      {
        path: 'mq',
        element: (
          <Suspense fallback={<Loading />}>
            <MQPage />
          </Suspense>
        ),
      },
      {
        path: 'pwdsecurity',
        element: (
          <Suspense fallback={<Loading />}>
            <PwdSecurityPage />
          </Suspense>
        ),
      },
      {
        path: 'geo',
        element: (
          <Suspense fallback={<Loading />}>
            <GeoPage />
          </Suspense>
        ),
      },
      {
        path: 'skeleton',
        element: (
          <Suspense fallback={<Loading />}>
            <SkeletonPage />
          </Suspense>
        ),
      },
      {
        path: 'diffview',
        element: (
          <Suspense fallback={<Loading />}>
            <DiffViewPage />
          </Suspense>
        ),
      },
      {
        path: 'leafletmap',
        element: (
          <Suspense fallback={<Loading />}>
            <LeafletMapPage />
          </Suspense>
        ),
      },
      {
        path: 'threegeo',
        element: (
          <Suspense fallback={<Loading />}>
            <ThreeGeoPage />
          </Suspense>
        ),
      },
      {
        path: 'particlesys',
        element: (
          <Suspense fallback={<Loading />}>
            <ParticleSysPage />
          </Suspense>
        ),
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
