import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Input,
  Row,
  Space,
  Statistic,
  Tag,
  Typography,
  message,
} from 'antd';
import { ArrowDownOutlined, ThunderboltOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

// ─── 常量 ─────────────────────────────────────────────────────────────────────

const ROW_HEIGHT = 40;       // 每行固定高度（px）
const BUFFER = 5;             // 可视区域上下各多渲染 BUFFER 行，防止白屏闪烁
const OVERSCAN = ROW_HEIGHT * BUFFER;
const PAGE_SIZE = 50;         // 每次向后端拉取的行数

// ─── 数据类型 ─────────────────────────────────────────────────────────────────

interface LogRow {
  index: number;
  ts: number;
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  service: string;
  msg: string;
  trace_id: string;
}

const LEVEL_COLOR: Record<string, string> = {
  DEBUG: '#9ca3af',
  INFO: '#3b82f6',
  WARN: '#f59e0b',
  ERROR: '#ef4444',
};

// ─── 单行渲染 ─────────────────────────────────────────────────────────────────

function LogRowItem({ row, style }: { row: LogRow; style: React.CSSProperties }) {
  const ts = new Date(row.ts).toISOString().replace('T', ' ').slice(0, 23);
  return (
    <div
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '0 16px',
        fontSize: 12,
        fontFamily: 'monospace',
        borderBottom: '1px solid #f3f4f6',
        boxSizing: 'border-box',
        background: row.index % 2 === 0 ? '#fff' : '#fafafa',
      }}
    >
      <Text type="secondary" style={{ fontSize: 11, flexShrink: 0, width: 70, color: '#9ca3af' }}>
        #{row.index}
      </Text>
      <Text style={{ fontSize: 11, flexShrink: 0, color: '#6b7280', width: 170 }}>{ts}</Text>
      <Tag
        color={LEVEL_COLOR[row.level]}
        style={{ fontSize: 10, padding: '0 6px', lineHeight: '18px', flexShrink: 0, margin: 0 }}
      >
        {row.level}
      </Tag>
      <Tag color="blue" style={{ fontSize: 10, padding: '0 6px', lineHeight: '18px', flexShrink: 0, margin: 0 }}>
        {row.service}
      </Tag>
      <Text ellipsis style={{ flex: 1, color: '#374151' }}>{row.msg}</Text>
      <Text type="secondary" style={{ fontSize: 10, flexShrink: 0 }}>{row.trace_id}</Text>
    </div>
  );
}

// ─── 占位行（缓存中没有数据时展示加载中） ──────────────────────────────────────

function PlaceholderRow({ index, style }: { index: number; style: React.CSSProperties }) {
  return (
    <div
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '0 16px',
        fontSize: 12,
        fontFamily: 'monospace',
        boxSizing: 'border-box',
        background: index % 2 === 0 ? '#fff' : '#fafafa',
      }}
    >
      <Text type="secondary" style={{ fontSize: 11, color: '#e5e7eb' }}>#{index}  加载中…</Text>
    </div>
  );
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

function Demo() {
  const [total, setTotal] = useState(0);
  const [description, setDescription] = useState('');
  const [cache, setCache] = useState<Map<number, LogRow>>(new Map());
  const [scrollTop, setScrollTop] = useState(0);
  const [containerH, setContainerH] = useState(600);
  const [jumpIndex, setJumpIndex] = useState('');
  const [renderCount, setRenderCount] = useState(0);
  const [fetchCount, setFetchCount] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<Set<number>>(new Set()); // 正在 fetch 的 offset，防重复

  // 拉取 stats
  useEffect(() => {
    client.get('/virtuallist/stats').then(({ data }) => {
      setTotal(data.total);
      setDescription(data.description);
    }).catch(() => message.error('加载数据失败'));
  }, []);

  // 监听容器高度变化
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setContainerH(entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 计算可视范围
  const startIndex = Math.max(0, Math.floor((scrollTop - OVERSCAN) / ROW_HEIGHT));
  const endIndex = Math.min(total - 1, Math.ceil((scrollTop + containerH + OVERSCAN) / ROW_HEIGHT));
  const visibleCount = endIndex - startIndex + 1;

  // 检测缺失行，批量拉取
  const fetchMissing = useCallback(
    async (start: number, end: number) => {
      if (total === 0) return;
      const missing: number[] = [];
      for (let i = start; i <= end; i++) {
        if (!cache.has(i)) missing.push(i);
      }
      if (missing.length === 0) return;

      // 对缺失的行按 PAGE_SIZE 分组发请求
      const groups: number[] = [];
      let groupStart = missing[0];
      groups.push(groupStart);
      for (let i = 1; i < missing.length; i++) {
        if (missing[i] - missing[i - 1] > 1) {
          groups.push(missing[i]);
        }
      }

      await Promise.all(
        groups.map(async (offset) => {
          if (pendingRef.current.has(offset)) return;
          pendingRef.current.add(offset);
          try {
            const { data } = await client.get<{ rows: LogRow[]; offset: number }>(
              `/virtuallist/items?offset=${offset}&limit=${PAGE_SIZE}`
            );
            setCache((prev) => {
              const next = new Map(prev);
              for (const row of data.rows) {
                next.set(row.index, row);
              }
              return next;
            });
            setFetchCount((c) => c + 1);
          } finally {
            pendingRef.current.delete(offset);
          }
        })
      );
    },
    [cache, total]
  );

  useEffect(() => {
    fetchMissing(startIndex, endIndex);
  }, [startIndex, endIndex, fetchMissing]);

  // 统计本次渲染的行数
  useEffect(() => {
    setRenderCount(visibleCount);
  }, [visibleCount]);

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  };

  const jumpTo = () => {
    const idx = parseInt(jumpIndex, 10);
    if (isNaN(idx) || idx < 0 || idx >= total) {
      message.warning(`请输入 0 ~ ${total - 1} 之间的行号`);
      return;
    }
    const el = containerRef.current;
    if (el) {
      el.scrollTop = idx * ROW_HEIGHT - containerH / 2;
    }
  };

  const jumpToBottom = () => {
    const el = containerRef.current;
    if (el) el.scrollTop = total * ROW_HEIGHT;
  };

  // 渲染的行
  const rows: JSX.Element[] = [];
  for (let i = startIndex; i <= endIndex; i++) {
    const row = cache.get(i);
    const style: React.CSSProperties = {
      position: 'absolute',
      top: i * ROW_HEIGHT,
      left: 0,
      right: 0,
      height: ROW_HEIGHT,
    };
    if (row) {
      rows.push(<LogRowItem key={i} row={row} style={style} />);
    } else {
      rows.push(<PlaceholderRow key={i} index={i} style={style} />);
    }
  }

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        message={`共 ${total.toLocaleString()} 行日志 · ${description}`}
        description="虚拟列表只渲染可视区域约 20 行 DOM，无论总行数多少，滚动都丝滑。"
      />

      {/* 统计 */}
      <Row gutter={16}>
        {[
          { label: '总行数', value: total.toLocaleString(), color: '#4f46e5' },
          { label: '当前渲染 DOM 行', value: renderCount, color: '#10b981' },
          { label: '已缓存行', value: cache.size, color: '#f59e0b' },
          { label: 'API 请求次数', value: fetchCount, color: '#0891b2' },
        ].map(({ label, value, color }) => (
          <Col span={6} key={label}>
            <Card size="small" style={{ textAlign: 'center' }}>
              <Statistic title={label} value={value} valueStyle={{ color, fontSize: 18 }} />
            </Card>
          </Col>
        ))}
      </Row>

      {/* 操作 */}
      <Card size="small" title="操作">
        <Space wrap>
          <Space.Compact>
            <Input
              placeholder="跳转到行号"
              value={jumpIndex}
              onChange={(e) => setJumpIndex(e.target.value)}
              onPressEnter={jumpTo}
              style={{ width: 140 }}
            />
            <Button type="primary" icon={<ThunderboltOutlined />} onClick={jumpTo}>跳转</Button>
          </Space.Compact>
          <Button icon={<ArrowDownOutlined />} onClick={jumpToBottom}>跳到末尾（第 {total.toLocaleString()} 行）</Button>
          <Button onClick={() => { setCache(new Map()); setFetchCount(0); }}>清除缓存</Button>
        </Space>
      </Card>

      {/* 表头 */}
      <div
        style={{
          display: 'flex',
          gap: 10,
          padding: '6px 16px',
          fontSize: 11,
          fontFamily: 'monospace',
          background: '#f8fafc',
          borderRadius: '8px 8px 0 0',
          border: '1px solid #e5e7eb',
          borderBottom: 'none',
          color: '#6b7280',
          fontWeight: 600,
        }}
      >
        <span style={{ width: 70 }}>行号</span>
        <span style={{ width: 170 }}>时间戳</span>
        <span style={{ width: 50 }}>级别</span>
        <span style={{ width: 90 }}>服务</span>
        <span style={{ flex: 1 }}>消息</span>
        <span>TraceID</span>
      </div>

      {/* 虚拟列表容器 */}
      <div
        ref={containerRef}
        onScroll={onScroll}
        style={{
          height: 520,
          overflowY: 'auto',
          position: 'relative',
          border: '1px solid #e5e7eb',
          borderRadius: '0 0 8px 8px',
        }}
      >
        {/* 撑开滚动高度的总占位 */}
        <div style={{ height: total * ROW_HEIGHT, position: 'relative' }}>
          {rows}
        </div>
      </div>

      <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center' }}>
        💡 渲染 DOM 行数始终 ≈ {Math.ceil(containerH / ROW_HEIGHT) + BUFFER * 2} 行（可视行 + 上下 buffer {BUFFER} 行），无论总行数是 1 万还是 100 万
      </div>
    </Space>
  );
}

export default function VirtualListPage() {
  return (
    <SceneShell
      title="虚拟列表（百万行）"
      icon="📋"
      demo={<Demo />}
      doc={doc}
      steps={steps}
    />
  );
}
