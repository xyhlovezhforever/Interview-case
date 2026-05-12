import client from './client';

export interface FieldSpec {
  id: string;
  type: 'input' | 'textarea' | 'number' | 'select' | 'radio' | 'date';
  label: string;
  name: string;
  required?: boolean;
  placeholder?: string;
  default?: string | number;
  options?: { label: string; value: string }[];
}

export interface FormSchemaDoc {
  id: number;
  name: string;
  form_schema: { fields: FieldSpec[] };
  owner_id: number;
  created_at: string;
  updated_at: string;
}

export const lowcodeApi = {
  list: () => client.get<FormSchemaDoc[]>('/lowcode/schemas').then((r) => r.data),
  create: (name: string, form_schema: { fields: FieldSpec[] }) =>
    client.post<FormSchemaDoc>('/lowcode/schemas', { name, form_schema }).then((r) => r.data),
  update: (id: number, name: string, form_schema: { fields: FieldSpec[] }) =>
    client.put<FormSchemaDoc>(`/lowcode/schemas/${id}`, { name, form_schema }).then((r) => r.data),
  remove: (id: number) => client.delete(`/lowcode/schemas/${id}`),
};
