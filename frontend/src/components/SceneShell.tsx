import { Button, Tabs } from 'antd';
import { MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons';
import { ReactNode, useState } from 'react';
import MarkdownDoc from './MarkdownDoc';

interface Props {
  title: string;
  icon?: string;
  demo: ReactNode;
  doc: string;
  steps?: string;
  code?: { language: string; content: string; filename?: string }[];
}

const STEPS_PANEL_WIDTH = 380;

export default function SceneShell({ title, icon, demo, doc, steps, code }: Props) {
  const [stepsOpen, setStepsOpen] = useState(true);

  // Demo Tab 内容: 左 Demo / 右测试步骤,各自独立滚动
  const demoWithSteps = steps ? (
    <div
      style={{
        display: 'flex',
        alignItems: 'stretch',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {/* 左:Demo 主区,自己滚 */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          padding: 24,
          overflowY: 'auto',
          height: '100%',
        }}
      >
        {demo}
      </div>

      {/* 右:测试步骤侧栏,自己滚 */}
      <div
        style={{
          width: stepsOpen ? STEPS_PANEL_WIDTH : 32,
          flexShrink: 0,
          borderLeft: '1px solid #f0f0f0',
          background: '#fafafa',
          transition: 'width 0.2s ease',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
        }}
      >
        <Button
          type="text"
          size="small"
          icon={stepsOpen ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          onClick={() => setStepsOpen((v) => !v)}
          style={{ position: 'absolute', top: 8, left: 4, zIndex: 2 }}
          title={stepsOpen ? '收起测试步骤' : '展开测试步骤'}
        />
        {stepsOpen && (
          <>
            {/* 固定标题 */}
            <div
              style={{
                padding: '10px 16px 10px 36px',
                borderBottom: '1px solid #e5e7eb',
                fontWeight: 600,
                color: '#4f46e5',
                fontSize: 13,
                background: '#fff',
                flexShrink: 0,
              }}
            >
              ✅ 测试步骤
            </div>
            {/* 滚动内容 */}
            <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', minHeight: 0 }}>
              <MarkdownDoc source={steps} compact />
            </div>
          </>
        )}
      </div>
    </div>
  ) : (
    <div className="scene-tab-demo">{demo}</div>
  );

  const items: { key: string; label: string; children: ReactNode }[] = [
    {
      key: 'demo',
      label: '🚀 Demo 演示',
      children: demoWithSteps,
    },
    {
      key: 'doc',
      label: '📖 原理讲解',
      children: (
        <div style={{ height: '100%', overflowY: 'auto' }}>
          <MarkdownDoc source={doc} />
        </div>
      ),
    },
  ];

  if (code && code.length > 0) {
    const codeMd = code
      .map((c) => `### ${c.filename ?? c.language}\n\n\`\`\`${c.language}\n${c.content}\n\`\`\``)
      .join('\n\n');
    items.push({
      key: 'code',
      label: '🧩 关键代码',
      children: (
        <div style={{ height: '100%', overflowY: 'auto' }}>
          <MarkdownDoc source={codeMd} />
        </div>
      ),
    });
  }

  return (
    <div
      style={{
        background: '#fff',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* 顶部:标题 + Tabs Bar,固定 */}
      <div
        style={{
          padding: '20px 24px 0',
          borderBottom: '1px solid #f0f0f0',
          background: '#fff',
          flexShrink: 0,
        }}
      >
        <h1
          style={{
            margin: '0 0 16px',
            fontSize: 20,
            fontWeight: 700,
            color: '#111827',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          {icon && <span>{icon}</span>}
          {title}
        </h1>
      </div>

      {/* Tabs 占满剩余空间,内部 children 自己处理滚动 */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <Tabs
          defaultActiveKey="demo"
          items={items}
          destroyInactiveTabPane={false}
          className="scene-shell-tabs"
          style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        />
      </div>
    </div>
  );
}
