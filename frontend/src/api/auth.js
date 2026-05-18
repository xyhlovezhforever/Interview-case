import client from './client';
export const authApi = {
    login: (username, password) => client.post('/auth/login', { username, password }).then((r) => r.data),
    register: (username, password, display_name = '') => client.post('/auth/register', { username, password, display_name }).then((r) => r.data),
    refresh: (refresh_token) => client.post('/auth/refresh', { refresh_token }).then((r) => r.data),
    logout: (refresh_token) => client.post('/auth/logout', { refresh_token }),
    me: () => client.get('/auth/me').then((r) => r.data),
};
