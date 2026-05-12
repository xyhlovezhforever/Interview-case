import client from './client';

export interface ChatHistoryItem {
  id: number;
  user_id: number;
  username: string;
  content: string;
  ts: string;
}

export const chatApi = {
  history: (room_id = 'lobby', limit = 50) =>
    client.get<ChatHistoryItem[]>(`/chat/history`, { params: { room_id, limit } }).then((r) => r.data),
};
