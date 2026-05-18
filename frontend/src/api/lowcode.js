import client from './client';
export const lowcodeApi = {
    list: () => client.get('/lowcode/schemas').then((r) => r.data),
    create: (name, form_schema) => client.post('/lowcode/schemas', { name, form_schema }).then((r) => r.data),
    update: (id, name, form_schema) => client.put(`/lowcode/schemas/${id}`, { name, form_schema }).then((r) => r.data),
    remove: (id) => client.delete(`/lowcode/schemas/${id}`),
};
