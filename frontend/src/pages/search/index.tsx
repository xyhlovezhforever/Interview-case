import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Input,
  List,
  Row,
  Space,
  Statistic,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DeleteOutlined,
  FireOutlined,
  SearchOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface SuggestItem {
  word: string;
  highlight: string;
  score: number;
}

interface HotItem {
  word: string;
  score: number;
}

// ─── Debounce hook ────────────────────────────────────────────────────────────

function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

// ─── 搜索延迟可视化 ───────────────────────────────────────────────────────────

function DebounceVisual({ raw, debounced }: { raw: string; debounced: string }) {
  return (
    <div style={{ display: 'flex', gap: 16, fontSize: 12, marginTop: 6 }}>
      <span>
        <Tag color="orange">即时值</Tag>
        <Text code>{raw || '(空)'}</Text>
      </span>
      <span>
        <Tag color="green">防抖值（300ms）</Tag>
        <Text code>{debounced || '(空)'}</Text>
      </span>
    </div>
  );
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

function Demo() {
  const [query, setQuery] = useState('');
  const [items, setSuggestions] = useState<SuggestItem[]>([]);
  const [hot, setHot] = useState<HotItem[]>([]);
  const [source, setSource] = useState('');
  const [loading, setLoading] = useState(false);
  const [historyLog, setHistoryLog] = useState<{ q: string; count: number; ts: string }[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const inputRef = useRef<any>(null);

  const debounced = useDebounce(query, 300);

  // 取热词
  const fetchHot = useCallback(async () => {
    try {
      const { data } = await client.get<{ items: HotItem[] }>('/search/hot?limit=10');
      setHot(data.items);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { fetchHot(); }, [fetchHot]);

  // 防抖触发搜索
  useEffect(() => {
    if (!debounced && !query) {
      setSuggestions([]);
      setSource('');
      return;
    }
    const fetchSuggest = async () => {
      setLoading(true);
      try {
        const { data } = await client.get<{ items: SuggestItem[]; source: string; q: string }>(
          `/search/suggest?q=${encodeURIComponent(debounced)}&limit=10`
        );
        setSuggestions(data.items);
        setSource(data.source);
        if (data.items.length > 0) setShowDropdown(true);
      } catch { /* ignore */ }
      finally {
        setLoading(false);
      }
    };
    fetchSuggest();
  }, [debounced]);

  const onSelect = async (word: string) => {
    setQuery(word);
    setShowDropdown(false);
    // 记录选词
    try {
      await client.post('/search/record', { word });
      setHistoryLog(prev => [
        { q: word, count: (prev.find(h => h.q === word)?.count ?? 0) + 1, ts: new Date().toLocaleTimeString() },
        ...prev.filter(h => h.q !== word),
      ].slice(0, 10));
      fetchHot();
    } catch { /* ignore */ }
  };

  const reset = async () => {
    await client.post('/search/reset');
    setHot([]);
    setHistoryLog([]);
    message.success('热词计数已重置');
  };

  return (
    <Row gutter={[16, 16]}>
      {/* ─ 左侧：搜索框 + 补全列表 ─ */}
      <Col xs={24} lg={14}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            message="演示步骤"
            description={
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                <li>在搜索框输入关键词（中/英均可），观察 300ms 防抖后触发补全</li>
                <li>点击候选词 → 热词频次+1，右侧热榜实时更新</li>
                <li>输入框留空时，下拉展示当前热词 Top-10</li>
                <li>反复选同一个词，看热榜排序变化</li>
              </ol>
            }
          />

          {/* 搜索框 */}
          <div style={{ position: 'relative' }}>
            <Input
              ref={inputRef}
              size="large"
              prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
              placeholder="输入关键词…（支持中文/英文前缀搜索）"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowDropdown(true);
              }}
              onFocus={() => setShowDropdown(true)}
              onBlur={() => setTimeout(() => setShowDropdown(false), 160)}
              allowClear
              style={{ fontSize: 16 }}
            />
            <DebounceVisual raw={query} debounced={debounced} />

            {/* 下拉建议 */}
            {showDropdown && (items.length > 0 || loading) && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  zIndex: 100,
                  background: '#fff',
                  border: '1px solid #e5e7eb',
                  borderRadius: 8,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.10)',
                  maxHeight: 360,
                  overflowY: 'auto',
                  marginTop: 6,
                }}
              >
                {source && (
                  <div style={{ padding: '6px 12px', borderBottom: '1px solid #f0f0f0', fontSize: 11, color: '#9ca3af' }}>
                    来源：{source === 'hot' ? '热词推荐' : 'Trie 前缀树'}
                    {loading && ' · 搜索中…'}
                  </div>
                )}
                {items.map((item, idx) => (
                  <div
                    key={idx}
                    onMouseDown={() => onSelect(item.word)}
                    style={{
                      padding: '10px 16px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      transition: 'background 0.1s',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = '#f5f3ff')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = '')}
                  >
                    <span
                      style={{ fontSize: 14 }}
                      dangerouslySetInnerHTML={{ __html: item.highlight }}
                    />
                    {item.score > 0 && (
                      <span style={{ fontSize: 11, color: '#9ca3af' }}>
                        <FireOutlined style={{ color: '#f59e0b' }} /> {item.score}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 技术实现说明 */}
          <Card size="small" title="技术实现说明" style={{ background: '#fafafa' }}>
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              {[
                ['Trie 前缀树', '每次插入 O(m)，前缀搜索 O(m + k)，m=词长，k=结果数'],
                ['防抖 debounce', '输入停止 300ms 后才发请求，避免每次击键都发一个请求'],
                ['高亮渲染', '后端 regex 把前缀包在 <mark>，前端 dangerouslySetInnerHTML 渲染'],
                ['热词排行', 'Redis ZSET：ZINCRBY O(log N)，ZREVRANGE O(log N + M)'],
                ['生产替代', 'Elasticsearch prefix query / Redis ZRANGEBYLEX / Trie 服务'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: 8, fontSize: 13 }}>
                  <Tag style={{ flexShrink: 0 }}>{k}</Tag>
                  <Text type="secondary">{v}</Text>
                </div>
              ))}
            </Space>
          </Card>

          {/* 最近选词历史 */}
          <Card size="small" title="本次会话选词历史">
            {historyLog.length === 0 ? (
              <Empty description="点击建议词后出现" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              historyLog.map((h, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                  <Text>{h.q}</Text>
                  <Space>
                    <Badge count={h.count} color="#4f46e5" overflowCount={99} />
                    <Text type="secondary" style={{ fontSize: 11 }}>{h.ts}</Text>
                  </Space>
                </div>
              ))
            )}
          </Card>
        </Space>
      </Col>

      {/* ─ 右侧：热词榜 ─ */}
      <Col xs={24} lg={10}>
        <Card
          size="small"
          title={<Space><FireOutlined style={{ color: '#f59e0b' }} /> 热词榜（实时）</Space>}
          extra={
            <Button size="small" icon={<DeleteOutlined />} onClick={reset}>
              重置
            </Button>
          }
        >
          {hot.length === 0 ? (
            <Empty description="选词后出现" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            hot.map((h, idx) => (
              <div
                key={h.word}
                onClick={() => onSelect(h.word)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '7px 4px',
                  borderBottom: idx < hot.length - 1 ? '1px solid #f3f4f6' : 'none',
                  cursor: 'pointer',
                  transition: 'background 0.1s',
                  borderRadius: 4,
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = '#faf5ff')}
                onMouseLeave={(e) => (e.currentTarget.style.background = '')}
              >
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 4,
                    background: idx < 3 ? ['#f59e0b', '#9ca3af', '#d97706'][idx] : '#e5e7eb',
                    color: idx < 3 ? '#fff' : '#6b7280',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 12,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}
                </span>
                <Text ellipsis style={{ flex: 1, fontSize: 13 }}>{h.word}</Text>
                <Statistic
                  value={h.score}
                  prefix={<ThunderboltOutlined style={{ fontSize: 10, color: '#f59e0b' }} />}
                  valueStyle={{ fontSize: 13, color: '#f59e0b' }}
                />
              </div>
            ))
          )}
          <div style={{ marginTop: 10, padding: '8px 4px', borderTop: '1px dashed #e5e7eb', fontSize: 11, color: '#9ca3af' }}>
            💡 Redis ZSET 存储，ZINCRBY 原子递增，ZREVRANGE 取 Top-N
          </div>
        </Card>
      </Col>
    </Row>
  );
}

export default function SearchPage() {
  return (
    <SceneShell
      title="搜索自动补全"
      icon="🔍"
      demo={<Demo />}
      doc={doc}
      steps={steps}
    />
  );
}
