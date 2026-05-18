import client from './client';
export const chatApi = {
    history: (room_id = 'lobby', limit = 50) => client.get(`/chat/history`, { params: { room_id, limit } }).then((r) => r.data),
};
