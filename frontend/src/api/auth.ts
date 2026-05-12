import client from './client';

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface UserInfo {
  id: number;
  username: string;
  display_name: string;
  roles: string[];
  permissions: string[];
  created_at: string;
}

export const authApi = {
  login: (username: string, password: string) =>
    client.post<TokenPair>('/auth/login', { username, password }).then((r) => r.data),

  register: (username: string, password: string, display_name = '') =>
    client.post<TokenPair>('/auth/register', { username, password, display_name }).then((r) => r.data),

  refresh: (refresh_token: string) =>
    client.post<TokenPair>('/auth/refresh', { refresh_token }).then((r) => r.data),

  logout: (refresh_token: string) => client.post('/auth/logout', { refresh_token }),

  me: () => client.get<UserInfo>('/auth/me').then((r) => r.data),
};
