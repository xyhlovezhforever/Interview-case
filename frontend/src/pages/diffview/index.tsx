import { useEffect, useState } from 'react';
import {
  Alert, Button, Card, Col, Row, Select, Space,
  Statistic, Switch, Tag, Typography, message,
} from 'antd';
import { CodeOutlined, DiffOutlined, SwapOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface DiffLine {
  type: 'equal' | 'insert' | 'delete';
  old_line: string | null;
  new_line: string | null;
  old_no: number | null;
  new_no: number | null;
  visible: boolean;
  index: number;
}

interface DiffResult {
  diff: DiffLine[];
  summary: {
    added: number;
    removed: number;
    unchanged: number;
    changed: number;
    total_old: number;
    total_new: number;
  };
}

// ─── 行号格式化 ───────────────────────────────────────────────────────────────

function LineNo({ n }: { n: number | null }) {
  return (
    <span style={{
      display: 'inline-block', width: 40, textAlign: 'right',
      color: '#9ca3af', fontSize: 11, userSelect: 'none',
      marginRight: 8, flexShrink: 0,
    }}>
      {n ?? ''}
    </span>
  );
}

// ─── 单行渲染 ─────────────────────────────────────────────────────────────────

const LINE_STYLES = {
  equal:  { bg: '#fff',       border: 'transparent', sign: ' ', color: '#374151' },
  insert: { bg: '#f0fdf4',    border: '#86efac',     sign: '+', color: '#15803d' },
  delete: { bg: '#fff1f2',    border: '#fca5a5',     sign: '-', color: '#b91c1c' },
};

function DiffLineRow({ line, sideBySide }: { line: DiffLine; style?: React.CSSProperties; sideBySide: boolean }) {
  const st = LINE_STYLES[line.type];

  if (sideBySide) {
    return (
      <div style={{ display: 'flex', borderBottom: '1px solid #f3f4f6' }}>
        {/* 旧 */}
        <div style={{
          flex: 1, minWidth: 0, padding: '1px 8px',
          background: line.type === 'delete' ? st.bg : line.type === 'equal' ? '#fff' : '#fafafa',
          borderRight: '1px solid #e5e7eb',
          display: 'flex', alignItems: 'baseline',
        }}>
          <LineNo n={line.old_no} />
          {line.type === 'delete' && <span style={{ color: '#ef4444', marginRight: 4 }}>-</span>}
          <Text style={{ fontSize: 12, fontFamily: 'monospace', color: line.type === 'delete' ? '#b91c1c' : '#374151', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {line.old_line ?? ''}
          </Text>
        </div>
        {/* 新 */}
        <div style={{
          flex: 1, minWidth: 0, padding: '1px 8px',
          background: line.type === 'insert' ? st.bg : line.type === 'equal' ? '#fff' : '#fafafa',
          display: 'flex', alignItems: 'baseline',
        }}>
          <LineNo n={line.new_no} />
          {line.type === 'insert' && <span style={{ color: '#10b981', marginRight: 4 }}>+</span>}
          <Text style={{ fontSize: 12, fontFamily: 'monospace', color: line.type === 'insert' ? '#15803d' : '#374151', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {line.new_line ?? ''}
          </Text>
        </div>
      </div>
    );
  }

  // Unified
  const content = line.type === 'delete' ? line.old_line : line.new_line;
  return (
    <div style={{
      display: 'flex', alignItems: 'baseline', padding: '1px 8px',
      background: st.bg, borderLeft: `3px solid ${st.border}`,
      borderBottom: '1px solid #f3f4f6',
    }}>
      <span style={{ color: st.color, marginRight: 4, fontSize: 12, fontFamily: 'monospace', flexShrink: 0 }}>{st.sign}</span>
      <LineNo n={line.type === 'delete' ? line.old_no : line.new_no} />
      <Text style={{ fontSize: 12, fontFamily: 'monospace', color: st.color, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
        {content ?? ''}
      </Text>
    </div>
  );
}

// ─── 折叠占位 ─────────────────────────────────────────────────────────────────

function CollapsedRow({ count }: { count: number }) {
  return (
    <div style={{ background: '#f8fafc', padding: '3px 16px', borderBottom: '1px solid #e5e7eb', color: '#9ca3af', fontSize: 12 }}>
      ⋯ {count} 行相同内容已折叠
    </div>
  );
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

const EXAMPLES = [
  { value: 'code_refactor', label: '代码重构：函数提取' },
  { value: 'config_change', label: '配置文件变更' },
  { value: 'api_response', label: 'API 响应结构演进' },
];

function Demo() {
  const [example, setExample] = useState('code_refactor');
  const [oldText, setOldText] = useState('');
  const [newText, setNewText] = useState('');
  const [result, setResult] = useState<DiffResult | null>(null);
  const [sideBySide, setSideBySide] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadExample = async (key: string) => {
    const { data } = await client.get<{ old: string; new: string }>(`/diffview/examples/${key}`);
    setOldText(data.old);
    setNewText(data.new);
    setResult(null);
  };

  useEffect(() => { loadExample('code_refactor'); }, []);

  const runDiff = async () => {
    if (!oldText && !newText) { message.warning('请输入或选择示例文本'); return; }
    setLoading(true);
    try {
      const { data } = await client.post<DiffResult>('/diffview/diff', {
        old_text: oldText,
        new_text: newText,
        context_lines: 3,
      });
      setResult(data);
    } finally {
      setLoading(false);
    }
  };

  // 渲染 diff 行，折叠连续的相同行
  const renderLines = (diff: DiffLine[]) => {
    const nodes: React.ReactNode[] = [];
    let collapsedCount = 0;

    for (let i = 0; i < diff.length; i++) {
      const line = diff[i];
      if (!line.visible && line.type === 'equal') {
        collapsedCount++;
      } else {
        if (collapsedCount > 0) {
          nodes.push(<CollapsedRow key={`c-${i}`} count={collapsedCount} />);
          collapsedCount = 0;
        }
        nodes.push(<DiffLineRow key={i} line={line} sideBySide={sideBySide} />);
      }
    }
    if (collapsedCount > 0) {
      nodes.push(<CollapsedRow key="c-end" count={collapsedCount} />);
    }
    return nodes;
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="选择预置示例或自己粘贴代码，点「运行 Diff」查看逐行对比。支持 Unified 和 Side-by-Side 两种视图。" />

      {/* 控制区 */}
      <Card size="small">
        <Space wrap>
          <Select value={example} onChange={v => { setExample(v); loadExample(v); setResult(null); }}
            style={{ width: 200 }} options={EXAMPLES} />
          <Button type="primary" icon={<DiffOutlined />} loading={loading} onClick={runDiff}>
            运行 Diff
          </Button>
          <Space>
            <Text style={{ fontSize: 12 }}>视图：</Text>
            <Switch
              checkedChildren="Side-by-Side" unCheckedChildren="Unified"
              checked={sideBySide} onChange={setSideBySide}
            />
          </Space>
        </Space>
      </Card>

      {/* 编辑区 */}
      {!result && (
        <Row gutter={12}>
          {[
            { label: '旧版本（Old）', val: oldText, set: setOldText, color: '#fff1f2' },
            { label: '新版本（New）', val: newText, set: setNewText, color: '#f0fdf4' },
          ].map(({ label, val, set, color }) => (
            <Col span={12} key={label}>
              <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 12 }}>{label}</Text></div>
              <textarea
                value={val}
                onChange={e => set(e.target.value)}
                style={{
                  width: '100%', height: 320, fontFamily: 'monospace', fontSize: 12,
                  padding: 12, border: '1px solid #e5e7eb', borderRadius: 6,
                  background: color, resize: 'vertical', lineHeight: 1.6,
                }}
              />
            </Col>
          ))}
        </Row>
      )}

      {/* Diff 结果 */}
      {result && (
        <>
          {/* 摘要 */}
          <Row gutter={12}>
            {[
              { label: '新增行', val: result.summary.added, color: '#10b981' },
              { label: '删除行', val: result.summary.removed, color: '#ef4444' },
              { label: '未改动', val: result.summary.unchanged, color: '#9ca3af' },
            ].map(({ label, val, color }) => (
              <Col span={8} key={label}>
                <Card size="small" style={{ textAlign: 'center' }}>
                  <Statistic title={label} value={val} valueStyle={{ color, fontSize: 20 }} />
                </Card>
              </Col>
            ))}
          </Row>

          {/* Diff 视图 */}
          <Card
            size="small"
            title={
              <Space>
                <CodeOutlined />
                Diff 对比
                <Tag color="green">+{result.summary.added}</Tag>
                <Tag color="red">-{result.summary.removed}</Tag>
                <Tag>{sideBySide ? 'Side-by-Side' : 'Unified'}</Tag>
              </Space>
            }
            extra={<Button size="small" onClick={() => setResult(null)}>重新编辑</Button>}
          >
            <div style={{
              maxHeight: 520, overflowY: 'auto',
              border: '1px solid #e5e7eb', borderRadius: 6,
              fontFamily: 'monospace',
            }}>
              {renderLines(result.diff)}
            </div>
          </Card>
        </>
      )}
    </Space>
  );
}

export default function DiffViewPage() {
  return <SceneShell title="Diff 对比查看器" icon="📝" demo={<Demo />} doc={doc} steps={steps} />;
}
