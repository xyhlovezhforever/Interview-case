import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Checkbox, DatePicker, Divider, Empty, Form, Input, InputNumber, List, Modal, Radio, Select, Space, Tag, Typography, message, } from 'antd';
import { CloseOutlined, DeleteOutlined, HolderOutlined, PlusOutlined, ReloadOutlined, SaveOutlined, } from '@ant-design/icons';
import { DndContext, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import SceneShell from '@/components/SceneShell';
import { lowcodeApi } from '@/api/lowcode';
import doc from './doc.md?raw';
import steps from './steps.md?raw';
const { Text } = Typography;
const COMPONENT_LIBRARY = [
    { type: 'input', label: '单行文本', defaultSpec: () => mkField('input', '单行文本') },
    { type: 'textarea', label: '多行文本', defaultSpec: () => mkField('textarea', '多行文本') },
    { type: 'number', label: '数字', defaultSpec: () => mkField('number', '数字') },
    { type: 'select', label: '下拉选择', defaultSpec: () => ({ ...mkField('select', '下拉选择'), options: [{ label: '选项 A', value: 'a' }, { label: '选项 B', value: 'b' }] }) },
    { type: 'radio', label: '单选', defaultSpec: () => ({ ...mkField('radio', '单选'), options: [{ label: '是', value: 'yes' }, { label: '否', value: 'no' }] }) },
    { type: 'date', label: '日期', defaultSpec: () => mkField('date', '日期') },
];
let _seq = 0;
function mkField(type, label) {
    _seq++;
    const id = `${type}_${Date.now()}_${_seq}`;
    return { id, type, label, name: `field_${_seq}`, required: false };
}
function SortableField({ field, selected, onSelect, onDelete, }) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id });
    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };
    return (_jsx("div", { ref: setNodeRef, style: style, onClick: onSelect, className: "lowcode-field", children: _jsx(Card, { size: "small", style: {
                marginBottom: 8,
                border: selected ? '2px solid #4f46e5' : '1px solid #e5e7eb',
                cursor: 'pointer',
            }, styles: { body: { padding: 12 } }, children: _jsxs("div", { style: { display: 'flex', alignItems: 'center', gap: 8 }, children: [_jsx("span", { ...attributes, ...listeners, style: { cursor: 'grab', color: '#9ca3af' }, children: _jsx(HolderOutlined, {}) }), _jsxs("div", { style: { flex: 1 }, children: [_jsxs("div", { style: { fontSize: 12, color: '#6b7280' }, children: [field.label, field.required && _jsx("span", { style: { color: '#ef4444' }, children: " *" }), _jsx(Tag, { style: { marginLeft: 6 }, children: field.type }), _jsxs(Text, { type: "secondary", style: { fontSize: 11 }, children: [' ', "name=", _jsx("code", { children: field.name })] })] }), _jsx(FieldPreview, { field: field })] }), _jsx(Button, { type: "text", size: "small", danger: true, icon: _jsx(DeleteOutlined, {}), onClick: (e) => { e.stopPropagation(); onDelete(); } })] }) }) }));
}
function FieldPreview({ field, value, onChange }) {
    const common = { value, onChange: (e) => onChange?.(e?.target ? e.target.value : e), placeholder: field.placeholder };
    switch (field.type) {
        case 'input':
            return _jsx(Input, { ...common });
        case 'textarea':
            return _jsx(Input.TextArea, { ...common, autoSize: { minRows: 2 } });
        case 'number':
            return _jsx(InputNumber, { value: value, onChange: onChange, style: { width: '100%' } });
        case 'select':
            return _jsx(Select, { value: value, onChange: onChange, style: { width: '100%' }, options: field.options, placeholder: field.placeholder });
        case 'radio':
            return (_jsx(Radio.Group, { value: value, onChange: (e) => onChange?.(e.target.value), children: field.options?.map((o) => _jsx(Radio, { value: o.value, children: o.label }, o.value)) }));
        case 'date':
            return _jsx(DatePicker, { value: value, onChange: onChange, style: { width: '100%' } });
        default:
            return null;
    }
}
function PropertyPanel({ field, onChange }) {
    return (_jsxs(Form, { layout: "vertical", size: "small", children: [_jsx(Form.Item, { label: "\u5B57\u6BB5\u6807\u7B7E (label)", children: _jsx(Input, { value: field.label, onChange: (e) => onChange({ ...field, label: e.target.value }) }) }), _jsx(Form.Item, { label: "\u5B57\u6BB5\u540D (name, \u63D0\u4EA4\u7528)", children: _jsx(Input, { value: field.name, onChange: (e) => onChange({ ...field, name: e.target.value }) }) }), _jsx(Form.Item, { label: "\u5360\u4F4D\u6587\u5B57", children: _jsx(Input, { value: field.placeholder, onChange: (e) => onChange({ ...field, placeholder: e.target.value }) }) }), _jsx(Form.Item, { children: _jsx(Checkbox, { checked: field.required, onChange: (e) => onChange({ ...field, required: e.target.checked }), children: "\u5FC5\u586B" }) }), (field.type === 'select' || field.type === 'radio') && (_jsx(Form.Item, { label: "\u9009\u9879 (\u4E00\u884C\u4E00\u4E2A: \u663E\u793A|\u503C)", children: _jsx(Input.TextArea, { rows: 4, value: field.options?.map((o) => `${o.label}|${o.value}`).join('\n'), onChange: (e) => onChange({
                        ...field,
                        options: e.target.value
                            .split('\n')
                            .map((l) => l.trim())
                            .filter(Boolean)
                            .map((l) => {
                            const [label, value] = l.split('|');
                            return { label: label || l, value: value || label || l };
                        }),
                    }) }) }))] }));
}
function Demo() {
    const [fields, setFields] = useState([]);
    const [selectedId, setSelectedId] = useState(null);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [savedList, setSavedList] = useState([]);
    const [currentName, setCurrentName] = useState('未命名表单');
    const [currentId, setCurrentId] = useState(null);
    const [previewValues, setPreviewValues] = useState({});
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
    const selected = useMemo(() => fields.find((f) => f.id === selectedId) || null, [fields, selectedId]);
    const refreshSaved = async () => {
        try {
            setSavedList(await lowcodeApi.list());
        }
        catch {
            /* ignore */
        }
    };
    useEffect(() => {
        refreshSaved();
    }, []);
    const addField = (type) => {
        const def = COMPONENT_LIBRARY.find((c) => c.type === type).defaultSpec();
        setFields((p) => [...p, def]);
        setSelectedId(def.id);
    };
    const onDragEnd = (e) => {
        const { active, over } = e;
        if (!over || active.id === over.id)
            return;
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
            }
            else {
                const r = await lowcodeApi.create(currentName, payload);
                setCurrentId(r.id);
                message.success(`已保存 #${r.id}`);
            }
            refreshSaved();
        }
        catch (e) {
            message.error(e?.response?.data?.detail ?? '保存失败');
        }
    };
    const load = (doc) => {
        setFields(doc.form_schema.fields ?? []);
        setCurrentName(doc.name);
        setCurrentId(doc.id);
        setSelectedId(null);
        message.success(`已加载 ${doc.name}`);
    };
    const remove = async (id) => {
        await lowcodeApi.remove(id);
        if (currentId === id) {
            setCurrentId(null);
            setFields([]);
        }
        refreshSaved();
    };
    return (_jsxs("div", { style: { display: 'grid', gridTemplateColumns: '180px 1fr 280px', gap: 12, height: 'calc(100vh - 280px)' }, children: [_jsxs(Card, { size: "small", title: "\u7EC4\u4EF6\u5E93", style: { overflow: 'auto' }, styles: { body: { padding: 8 } }, children: [_jsx(Space, { direction: "vertical", style: { width: '100%' }, children: COMPONENT_LIBRARY.map((c) => (_jsx(Button, { icon: _jsx(PlusOutlined, {}), block: true, onClick: () => addField(c.type), children: c.label }, c.type))) }), _jsx(Divider, { style: { margin: '12px 0' } }), _jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: "\u5DF2\u4FDD\u5B58 schema" }), _jsx(Button, { block: true, size: "small", icon: _jsx(ReloadOutlined, {}), onClick: refreshSaved, style: { margin: '6px 0' }, children: "\u5237\u65B0\u5217\u8868" }), _jsx(List, { size: "small", dataSource: savedList, locale: { emptyText: '无' }, renderItem: (item) => (_jsx(List.Item, { actions: [
                                _jsx(Button, { size: "small", type: "link", onClick: () => load(item), children: "\u52A0\u8F7D" }, "load"),
                                _jsx(Button, { size: "small", type: "link", danger: true, icon: _jsx(CloseOutlined, {}), onClick: () => remove(item.id) }, "del"),
                            ], children: _jsx(Text, { ellipsis: true, children: item.name }) })) })] }), _jsxs(Card, { size: "small", title: _jsxs(Space, { children: ["\u753B\u5E03", _jsx(Input, { size: "small", value: currentName, onChange: (e) => setCurrentName(e.target.value), style: { width: 180 }, placeholder: "\u8868\u5355\u540D" }), currentId && _jsxs(Tag, { color: "blue", children: ["#", currentId] })] }), extra: _jsxs(Space, { children: [_jsx(Button, { onClick: () => setPreviewOpen(true), children: "\u9884\u89C8" }), _jsx(Button, { type: "primary", icon: _jsx(SaveOutlined, {}), onClick: save, children: "\u4FDD\u5B58" })] }), styles: { body: { padding: 12, overflow: 'auto' } }, children: [fields.length === 0 ? (_jsx(Empty, { description: "\u70B9\u51FB\u5DE6\u4FA7\u7EC4\u4EF6\u6DFB\u52A0", style: { marginTop: 60 } })) : (_jsx(DndContext, { sensors: sensors, onDragEnd: onDragEnd, children: _jsx(SortableContext, { items: fields.map((f) => f.id), strategy: verticalListSortingStrategy, children: fields.map((f) => (_jsx(SortableField, { field: f, selected: selectedId === f.id, onSelect: () => setSelectedId(f.id), onDelete: () => setFields((p) => p.filter((x) => x.id !== f.id)) }, f.id))) }) })), _jsx(Divider, {}), _jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: "\u5B9E\u65F6 Schema JSON" }), _jsx("pre", { style: { background: '#1e293b', color: '#94a3b8', padding: 8, borderRadius: 4, fontSize: 11, maxHeight: 200, overflow: 'auto' }, children: JSON.stringify({ name: currentName, fields }, null, 2) })] }), _jsx(Card, { size: "small", title: "\u5C5E\u6027\u914D\u7F6E", styles: { body: { padding: 12 } }, children: selected ? (_jsx(PropertyPanel, { field: selected, onChange: (updated) => setFields((p) => p.map((f) => (f.id === updated.id ? updated : f))) })) : (_jsx(Empty, { description: "\u70B9\u51FB\u753B\u5E03\u4E2D\u7684\u5B57\u6BB5\u7F16\u8F91\u5C5E\u6027", image: Empty.PRESENTED_IMAGE_SIMPLE })) }), _jsxs(Modal, { title: "\u9884\u89C8(\u771F\u5B9E\u8868\u5355)", open: previewOpen, onCancel: () => setPreviewOpen(false), onOk: () => {
                    message.success('提交数据 (Demo 不真正发送): ' + JSON.stringify(previewValues));
                    setPreviewOpen(false);
                }, okText: "\u63D0\u4EA4", cancelText: "\u5173\u95ED", children: [_jsx(Form, { layout: "vertical", children: fields.map((f) => (_jsx(Form.Item, { label: f.label, required: f.required, help: f.required && !previewValues[f.name] ? '必填' : '', validateStatus: f.required && !previewValues[f.name] ? 'error' : '', children: _jsx(FieldPreview, { field: f, value: previewValues[f.name], onChange: (v) => setPreviewValues((p) => ({ ...p, [f.name]: v })) }) }, f.id))) }), _jsx(Text, { type: "secondary", style: { fontSize: 12 }, children: "\u63D0\u4EA4\u540E\u5F39 message,\u4E0D\u771F\u6B63\u53D1\u9001\u7ED9\u540E\u7AEF(\u90A3\u662F\u4E1A\u52A1\u65B9\u8868\u5355\u7684\u4E8B,\u4E0D\u662F\u5E73\u53F0\u7684\u4E8B)\u3002" })] })] }));
}
export default function LowcodePage() {
    return _jsx(SceneShell, { title: "\u4F4E\u4EE3\u7801\u8868\u5355", demo: _jsx(Demo, {}), doc: doc, steps: steps });
}
