import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { Button, Tabs } from 'antd';
import { MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons';
import { useState } from 'react';
import MarkdownDoc from './MarkdownDoc';
const STEPS_PANEL_WIDTH = 380;
export default function SceneShell({ title, icon, demo, doc, steps, code }) {
    const [stepsOpen, setStepsOpen] = useState(true);
    // Demo Tab 内容: 左 Demo / 右测试步骤,各自独立滚动
    const demoWithSteps = steps ? (_jsxs("div", { style: {
            display: 'flex',
            alignItems: 'stretch',
            height: '100%',
            overflow: 'hidden',
        }, children: [_jsx("div", { style: {
                    flex: 1,
                    minWidth: 0,
                    padding: 24,
                    overflowY: 'auto',
                    height: '100%',
                }, children: demo }), _jsxs("div", { style: {
                    width: stepsOpen ? STEPS_PANEL_WIDTH : 32,
                    flexShrink: 0,
                    borderLeft: '1px solid #f0f0f0',
                    background: '#fafafa',
                    transition: 'width 0.2s ease',
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    height: '100%',
                }, children: [_jsx(Button, { type: "text", size: "small", icon: stepsOpen ? _jsx(MenuUnfoldOutlined, {}) : _jsx(MenuFoldOutlined, {}), onClick: () => setStepsOpen((v) => !v), style: { position: 'absolute', top: 8, left: 4, zIndex: 2 }, title: stepsOpen ? '收起测试步骤' : '展开测试步骤' }), stepsOpen && (_jsxs(_Fragment, { children: [_jsx("div", { style: {
                                    padding: '10px 16px 10px 36px',
                                    borderBottom: '1px solid #e5e7eb',
                                    fontWeight: 600,
                                    color: '#4f46e5',
                                    fontSize: 13,
                                    background: '#fff',
                                    flexShrink: 0,
                                }, children: "\u2705 \u6D4B\u8BD5\u6B65\u9AA4" }), _jsx("div", { style: { flex: 1, overflowY: 'auto', overflowX: 'hidden', minHeight: 0 }, children: _jsx(MarkdownDoc, { source: steps, compact: true }) })] }))] })] })) : (_jsx("div", { className: "scene-tab-demo", children: demo }));
    const items = [
        {
            key: 'demo',
            label: '🚀 Demo 演示',
            children: demoWithSteps,
        },
        {
            key: 'doc',
            label: '📖 原理讲解',
            children: (_jsx("div", { style: { height: '100%', overflowY: 'auto' }, children: _jsx(MarkdownDoc, { source: doc }) })),
        },
    ];
    if (code && code.length > 0) {
        const codeMd = code
            .map((c) => `### ${c.filename ?? c.language}\n\n\`\`\`${c.language}\n${c.content}\n\`\`\``)
            .join('\n\n');
        items.push({
            key: 'code',
            label: '🧩 关键代码',
            children: (_jsx("div", { style: { height: '100%', overflowY: 'auto' }, children: _jsx(MarkdownDoc, { source: codeMd }) })),
        });
    }
    return (_jsxs("div", { style: {
            background: '#fff',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
        }, children: [_jsx("div", { style: {
                    padding: '20px 24px 0',
                    borderBottom: '1px solid #f0f0f0',
                    background: '#fff',
                    flexShrink: 0,
                }, children: _jsxs("h1", { style: {
                        margin: '0 0 16px',
                        fontSize: 20,
                        fontWeight: 700,
                        color: '#111827',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                    }, children: [icon && _jsx("span", { children: icon }), title] }) }), _jsx("div", { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }, children: _jsx(Tabs, { defaultActiveKey: "demo", items: items, destroyInactiveTabPane: false, className: "scene-shell-tabs", style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } }) })] }));
}
