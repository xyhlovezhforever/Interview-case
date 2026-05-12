import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Checkbox,
  DatePicker,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Radio,
  Select,
  Space,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CloseOutlined,
  DeleteOutlined,
  HolderOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import { DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import SceneShell from '@/components/SceneShell';
import { lowcodeApi, type FieldSpec, type FormSchemaDoc } from '@/api/lowcode';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

const COMPONENT_LIBRARY: { type: FieldSpec['type']; label: string; defaultSpec: () => FieldSpec }[] = [
  { type: 'input', label: '单行文本', defaultSpec: () => mkField('input', '单行文本') },
  { type: 'textarea', label: '多行文本', defaultSpec: () => mkField('textarea', '多行文本') },
  { type: 'number', label: '数字', defaultSpec: () => mkField('number', '数字') },
  { type: 'select', label: '下拉选择', defaultSpec: () => ({ ...mkField('select', '下拉选择'), options: [{ label: '选项 A', value: 'a' }, { label: '选项 B', value: 'b' }] }) },
  { type: 'radio', label: '单选', defaultSpec: () => ({ ...mkField('radio', '单选'), options: [{ label: '是', value: 'yes' }, { label: '否', value: 'no' }] }) },
  { type: 'date', label: '日期', defaultSpec: () => mkField('date', '日期') },
];

let _seq = 0;
function mkField(type: FieldSpec['type'], label: string): FieldSpec {
  _seq++;
  const id = `${type}_${Date.now()}_${_seq}`;
  return { id, type, label, name: `field_${_seq}`, required: false };
}

function SortableField({
  field,
  selected,
  onSelect,
  onDelete,
}: {
  field: FieldSpec;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onSelect}
      className="lowcode-field"
    >
      <Card
        size="small"
        style={{
          marginBottom: 8,
          border: selected ? '2px solid #4f46e5' : '1px solid #e5e7eb',
          cursor: 'pointer',
        }}
        styles={{ body: { padding: 12 } }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span {...attributes} {...listeners} style={{ cursor: 'grab', color: '#9ca3af' }}>
            <HolderOutlined />
          </span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, color: '#6b7280' }}>
              {field.label}
              {field.required && <span style={{ color: '#ef4444' }}> *</span>}
              <Tag style={{ marginLeft: 6 }}>{field.type}</Tag>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {' '}name=<code>{field.name}</code>
              </Text>
            </div>
            <FieldPreview field={field} />
          </div>
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={(e) => { e.stopPropagation(); onDelete(); }} />
        </div>
      </Card>
    </div>
  );
}

function FieldPreview({ field, value, onChange }: { field: FieldSpec; value?: any; onChange?: (v: any) => void }) {
  const common = { value, onChange: (e: any) => onChange?.(e?.target ? e.target.value : e), placeholder: field.placeholder };
  switch (field.type) {
    case 'input':
      return <Input {...common} />;
    case 'textarea':
      return <Input.TextArea {...common} autoSize={{ minRows: 2 }} />;
    case 'number':
      return <InputNumber value={value} onChange={onChange} style={{ width: '100%' }} />;
    case 'select':
      return <Select value={value} onChange={onChange} style={{ width: '100%' }} options={field.options} placeholder={field.placeholder} />;
    case 'radio':
      return (
        <Radio.Group value={value} onChange={(e) => onChange?.(e.target.value)}>
          {field.options?.map((o) => <Radio key={o.value} value={o.value}>{o.label}</Radio>)}
        </Radio.Group>
      );
    case 'date':
      return <DatePicker value={value} onChange={onChange} style={{ width: '100%' }} />;
    default:
      return null;
  }
}

function PropertyPanel({ field, onChange }: { field: FieldSpec; onChange: (f: FieldSpec) => void }) {
  return (
    <Form layout="vertical" size="small">
      <Form.Item label="字段标签 (label)">
        <Input value={field.label} onChange={(e) => onChange({ ...field, label: e.target.value })} />
      </Form.Item>
      <Form.Item label="字段名 (name, 提交用)">
        <Input value={field.name} onChange={(e) => onChange({ ...field, name: e.target.value })} />
      </Form.Item>
      <Form.Item label="占位文字">
        <Input value={field.placeholder} onChange={(e) => onChange({ ...field, placeholder: e.target.value })} />
      </Form.Item>
      <Form.Item>
        <Checkbox checked={field.required} onChange={(e) => onChange({ ...field, required: e.target.checked })}>
          必填
        </Checkbox>
      </Form.Item>
      {(field.type === 'select' || field.type === 'radio') && (
        <Form.Item label="选项 (一行一个: 显示|值)">
          <Input.TextArea
            rows={4}
            value={field.options?.map((o) => `${o.label}|${o.value}`).join('\n')}
            onChange={(e) =>
              onChange({
                ...field,
                options: e.target.value
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .map((l) => {
                    const [label, value] = l.split('|');
                    return { label: label || l, value: value || label || l };
                  }),
              })
            }
          />
        </Form.Item>
      )}
    </Form>
  );
}

function Demo() {
  const [fields, setFields] = useState<FieldSpec[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [savedList, setSavedList] = useState<FormSchemaDoc[]>([]);
  const [currentName, setCurrentName] = useState('未命名表单');
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [previewValues, setPreviewValues] = useState<Record<string, any>>({});

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const selected = useMemo(() => fields.find((f) => f.id === selectedId) || null, [fields, selectedId]);

  const refreshSaved = async () => {
    try {
      setSavedList(await lowcodeApi.list());
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    refreshSaved();
  }, []);

  const addField = (type: FieldSpec['type']) => {
    const def = COMPONENT_LIBRARY.find((c) => c.type === type)!.defaultSpec();
    setFields((p) => [...p, def]);
    setSelectedId(def.id);
  };

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setFields((items) => {
      const from = items.findIndex((i) => i.id === active.id);
      const to = items.findIndex((i) => i.id === over.id);
      return arrayMove(items, from, to);
    });
  };

  const save = async () => {
    if (fields.length === 0) {
      message.warning('画布是空的');
      return;
    }
    try {
      const payload = { fields };
      if (currentId) {
        const r = await lowcodeApi.update(currentId, currentName, payload);
        setCurrentId(r.id);
        message.success(`已更新 #${r.id}`);
      } else {
        const r = await lowcodeApi.create(currentName, payload);
        setCurrentId(r.id);
        message.success(`已保存 #${r.id}`);
      }
      refreshSaved();
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '保存失败');
    }
  };

  const load = (doc: FormSchemaDoc) => {
    setFields(doc.form_schema.fields ?? []);
    setCurrentName(doc.name);
    setCurrentId(doc.id);
    setSelectedId(null);
    message.success(`已加载 ${doc.name}`);
  };

  const remove = async (id: number) => {
    await lowcodeApi.remove(id);
    if (currentId === id) {
      setCurrentId(null);
      setFields([]);
    }
    refreshSaved();
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr 280px', gap: 12, height: 'calc(100vh - 280px)' }}>
      {/* 左: 组件库 + 已保存列表 */}
      <Card size="small" title="组件库" style={{ overflow: 'auto' }} styles={{ body: { padding: 8 } }}>
        <Space direction="vertical" style={{ width: '100%' }}>
          {COMPONENT_LIBRARY.map((c) => (
            <Button key={c.type} icon={<PlusOutlined />} block onClick={() => addField(c.type)}>
              {c.label}
            </Button>
          ))}
        </Space>
        <Divider style={{ margin: '12px 0' }} />
        <Text type="secondary" style={{ fontSize: 12 }}>已保存 schema</Text>
        <Button block size="small" icon={<ReloadOutlined />} onClick={refreshSaved} style={{ margin: '6px 0' }}>
          刷新列表
        </Button>
        <List
          size="small"
          dataSource={savedList}
          locale={{ emptyText: '无' }}
          renderItem={(item) => (
            <List.Item
              actions={[
                <Button key="load" size="small" type="link" onClick={() => load(item)}>加载</Button>,
                <Button key="del" size="small" type="link" danger icon={<CloseOutlined />} onClick={() => remove(item.id)} />,
              ]}
            >
              <Text ellipsis>{item.name}</Text>
            </List.Item>
          )}
        />
      </Card>

      {/* 中: 画布 */}
      <Card
        size="small"
        title={
          <Space>
            画布
            <Input
              size="small"
              value={currentName}
              onChange={(e) => setCurrentName(e.target.value)}
              style={{ width: 180 }}
              placeholder="表单名"
            />
            {currentId && <Tag color="blue">#{currentId}</Tag>}
          </Space>
        }
        extra={
          <Space>
            <Button onClick={() => setPreviewOpen(true)}>预览</Button>
            <Button type="primary" icon={<SaveOutlined />} onClick={save}>
              保存
            </Button>
          </Space>
        }
        styles={{ body: { padding: 12, overflow: 'auto' } }}
      >
        {fields.length === 0 ? (
          <Empty description="点击左侧组件添加" style={{ marginTop: 60 }} />
        ) : (
          <DndContext sensors={sensors} onDragEnd={onDragEnd}>
            <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
              {fields.map((f) => (
                <SortableField
                  key={f.id}
                  field={f}
                  selected={selectedId === f.id}
                  onSelect={() => setSelectedId(f.id)}
                  onDelete={() => setFields((p) => p.filter((x) => x.id !== f.id))}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
        <Divider />
        <Text type="secondary" style={{ fontSize: 12 }}>实时 Schema JSON</Text>
        <pre style={{ background: '#1e293b', color: '#94a3b8', padding: 8, borderRadius: 4, fontSize: 11, maxHeight: 200, overflow: 'auto' }}>
          {JSON.stringify({ name: currentName, fields }, null, 2)}
        </pre>
      </Card>

      {/* 右: 属性 */}
      <Card size="small" title="属性配置" styles={{ body: { padding: 12 } }}>
        {selected ? (
          <PropertyPanel
            field={selected}
            onChange={(updated) => setFields((p) => p.map((f) => (f.id === updated.id ? updated : f)))}
          />
        ) : (
          <Empty description="点击画布中的字段编辑属性" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </Card>

      <Modal
        title="预览(真实表单)"
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        onOk={() => {
          message.success('提交数据 (Demo 不真正发送): ' + JSON.stringify(previewValues));
          setPreviewOpen(false);
        }}
        okText="提交"
        cancelText="关闭"
      >
        <Form layout="vertical">
          {fields.map((f) => (
            <Form.Item
              key={f.id}
              label={f.label}
              required={f.required}
              help={f.required && !previewValues[f.name] ? '必填' : ''}
              validateStatus={f.required && !previewValues[f.name] ? 'error' : ''}
            >
              <FieldPreview
                field={f}
                value={previewValues[f.name]}
                onChange={(v) => setPreviewValues((p) => ({ ...p, [f.name]: v }))}
              />
            </Form.Item>
          ))}
        </Form>
        <Text type="secondary" style={{ fontSize: 12 }}>
          提交后弹 message,不真正发送给后端(那是业务方表单的事,不是平台的事)。
        </Text>
      </Modal>
    </div>
  );
}

export default function LowcodePage() {
  return <SceneShell title="低代码表单" demo={<Demo />} doc={doc} steps={steps} />;
}
