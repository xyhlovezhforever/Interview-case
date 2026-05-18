import client from './client';
export const seckillApi = {
    activities: () => client.get('/seckill/activities').then((r) => r.data),
    myOrders: () => client.get('/seckill/orders/me').then((r) => r.data),
    join: (productId) => client.post(`/seckill/join/${productId}`).then((r) => r.data),
    warmup: (payload) => client.post('/seckill/admin/warmup', payload).then((r) => r.data),
};
