import client from './client';

export interface Activity {
  id: number;
  name: string;
  price_cents: number;
  total_stock: number;
  remaining: number;
  start_at: string;
  end_at: string;
}

export interface Order {
  id: number;
  order_no: string;
  product_id: number;
  status: string;
  created_at: string;
}

export const seckillApi = {
  activities: () => client.get<Activity[]>('/seckill/activities').then((r) => r.data),
  myOrders: () => client.get<Order[]>('/seckill/orders/me').then((r) => r.data),
  join: (productId: number) => client.post(`/seckill/join/${productId}`).then((r) => r.data),
  warmup: (payload: { stock: number; duration_seconds: number; start_in_seconds: number; name?: string }) =>
    client.post('/seckill/admin/warmup', payload).then((r) => r.data),
};
