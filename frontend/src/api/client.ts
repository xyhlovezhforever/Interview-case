/**
 * axios 实例 + 拦截器。
 *
 * 关键逻辑:
 * 1. 请求拦截: 注入 access token
 * 2. 响应拦截: 401 时尝试用 refresh token 静默续期
 * 3. 续期并发控制: 多个请求同时 401 时只发一次 refresh,其他等待结果重放
 */
import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '@/store/auth';

const client = axios.create({ baseURL: '/api', timeout: 10000 });

client.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// 并发 refresh 控制
let refreshing: Promise<string | null> | null = null;
const waitingQueue: Array<(token: string | null) => void> = [];

async function doRefresh(): Promise<string | null> {
  const { refreshToken, setTokens, clear } = useAuthStore.getState();
  if (!refreshToken) {
    clear();
    return null;
  }
  try {
    const { data } = await axios.post('/api/auth/refresh', { refresh_token: refreshToken });
    setTokens(data.access_token, data.refresh_token);
    return data.access_token;
  } catch {
    clear();
    return null;
  }
}

client.interceptors.response.use(
  (resp) => resp,
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
    const status = error.response?.status;

    if (status === 401 && original && !original._retried && !original.url?.includes('/auth/')) {
      original._retried = true;
      if (!refreshing) {
        refreshing = doRefresh().finally(() => {
          refreshing = null;
        });
        const newToken = await refreshing;
        waitingQueue.splice(0).forEach((cb) => cb(newToken));
        if (!newToken) return Promise.reject(error);
        original.headers!.Authorization = `Bearer ${newToken}`;
        return client(original);
      }
      // 已经有 refresh 在跑,挂队列
      return new Promise((resolve, reject) => {
        waitingQueue.push((newToken) => {
          if (!newToken) {
            reject(error);
            return;
          }
          original.headers!.Authorization = `Bearer ${newToken}`;
          resolve(client(original));
        });
      });
    }

    return Promise.reject(error);
  },
);

export default client;
