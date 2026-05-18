import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Button, Card, Col, Radio, Row, Select, Skeleton,
  Space, Statistic, Tag, Typography, message,
} from 'antd';
import { EyeOutlined, HeartOutlined, ReloadOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface FeedItem {
  id: number;
  title: string;
  author: string;
  tags: string[];
  read_time: number;
  likes: number;
  img_url: string;
  img_width: number;
  img_height: number;
  aspect_ratio: number;
  created_at: string;
}

// ─── 骨架屏单卡片 ──────────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <Card size="small" style={{ marginBottom: 12 }}>
      <Skeleton.Image style={{ width: '100%', height: 160, marginBottom: 12 }} active />
      <Skeleton active paragraph={{ rows: 2 }} />
    </Card>
  );
}

// ─── 懒加载图片（IntersectionObserver） ───────────────────────────────────────

function LazyImage({
  src, alt, aspectRatio, width,
}: {
  src: string; alt: string; aspectRatio: number; width: number;
}) {
  const [loaded, setLoaded] = useState(false);
  const [inView, setInView] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setInView(true); observer.disconnect(); } },
      { rootMargin: '100px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const h = Math.round(width * aspectRatio);

  return (
    <div
      ref={ref}
      style={{
        width: '100%',
        paddingBottom: `${aspectRatio * 100}%`, // 保持宽高比，防 CLS
        position: 'relative',
        background: '#f3f4f6',
        overflow: 'hidden',
        borderRadius: 6,
        marginBottom: 8,
      }}
    >
      {inView && (
        <img
          src={src}
          alt={alt}
          onLoad={() => setLoaded(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transition: 'opacity 0.4s',
            opacity: loaded ? 1 : 0,
          }}
        />
      )}
      {!loaded && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#9ca3af',
            fontSize: 12,
          }}
        >
          {inView ? '加载中…' : '等待进入视口'}
        </div>
      )}
    </div>
  );
}

// ─── 真实卡片 ─────────────────────────────────────────────────────────────────

function FeedCard({ item, showLazy }: { item: FeedItem; showLazy: boolean }) {
  return (
    <Card size="small" style={{ marginBottom: 12 }}>
      {showLazy ? (
        <LazyImage
          src={item.img_url}
          alt={item.title}
          aspectRatio={item.aspect_ratio}
          width={300}
        />
      ) : (
        <div
          style={{
            width: '100%',
            paddingBottom: `${item.aspect_ratio * 100}%`,
            background: '#f3f4f6',
            borderRadius: 6,
            marginBottom: 8,
            position: 'relative',
          }}
        >
          <img
            src={item.img_url}
            alt={item.title}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </div>
      )}
      <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>{item.title}</div>
      <Space size={4} style={{ marginBottom: 6 }}>
        {item.tags.map(t => <Tag key={t} style={{ fontSize: 10, margin: 0 }}>{t}</Tag>)}
      </Space>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#6b7280' }}>
        <Text type="secondary">{item.author} · {item.read_time} 分钟阅读</Text>
        <Space>
          <HeartOutlined /> {item.likes}
        </Space>
      </div>
    </Card>
  );
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

function Demo() {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [delay, setDelay] = useState(1500);
  const [mode, setMode] = useState<'skeleton' | 'eager'>('skeleton');
  const [showLazy, setShowLazy] = useState(true);
  const [loadTime, setLoadTime] = useState<number | null>(null);
  const [renderCount, setRenderCount] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setItems([]);
    setLoadTime(null);
    const t0 = Date.now();
    try {
      const { data } = await client.get<{ items: FeedItem[] }>(
        `/skeleton/feed?page=1&page_size=6&delay_ms=${delay}`
      );
      setItems(data.items);
      setLoadTime(Date.now() - t0);
      setRenderCount(c => c + 1);
    } catch {
      message.error('加载失败');
    } finally {
      setLoading(false);
    }
  }, [delay]);

  useEffect(() => { load(); }, []);

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon
        message="演示说明"
        description="调整网络延迟后点「重新加载」，观察骨架屏 vs 无骨架屏的体验差异。勾选懒加载后向下滚动，观察图片仅在进入视口时加载。"
      />

      {/* 控制区 */}
      <Card size="small" title="控制面板">
        <Row gutter={[16, 8]} align="middle">
          <Col>
            <Text style={{ fontSize: 12 }}>网络延迟：</Text>
            <Select value={delay} onChange={setDelay} style={{ width: 130 }} size="small"
              options={[
                { value: 0, label: '极快（0ms）' },
                { value: 500, label: '较快（500ms）' },
                { value: 1500, label: '一般（1.5s）' },
                { value: 3000, label: '慢速（3s）' },
              ]}
            />
          </Col>
          <Col>
            <Text style={{ fontSize: 12 }}>加载方式：</Text>
            <Radio.Group value={mode} onChange={e => setMode(e.target.value)} size="small" optionType="button" buttonStyle="solid">
              <Radio.Button value="skeleton">骨架屏</Radio.Button>
              <Radio.Button value="eager">直接等待</Radio.Button>
            </Radio.Group>
          </Col>
          <Col>
            <Text style={{ fontSize: 12 }}>图片懒加载：</Text>
            <Radio.Group value={showLazy ? 'lazy' : 'eager'} onChange={e => setShowLazy(e.target.value === 'lazy')} size="small" optionType="button" buttonStyle="solid">
              <Radio.Button value="lazy">懒加载</Radio.Button>
              <Radio.Button value="eager">立即加载</Radio.Button>
            </Radio.Group>
          </Col>
          <Col>
            <Button type="primary" icon={<ReloadOutlined />} onClick={load} loading={loading}>
              重新加载
            </Button>
          </Col>
        </Row>
        {loadTime !== null && (
          <div style={{ marginTop: 8 }}>
            <Tag color="blue">实际加载耗时：{loadTime}ms</Tag>
            <Tag color="green">已刷新 {renderCount} 次</Tag>
          </div>
        )}
      </Card>

      {/* 内容区 */}
      <Row gutter={[16, 0]}>
        {(loading && mode === 'skeleton'
          ? Array.from({ length: 6 })
          : items
        ).map((item, i) => (
          <Col xs={24} sm={12} lg={8} key={i}>
            {loading && mode === 'skeleton'
              ? <SkeletonCard />
              : loading && mode === 'eager'
              ? null
              : <FeedCard item={item as FeedItem} showLazy={showLazy} />
            }
          </Col>
        ))}
        {loading && mode === 'eager' && (
          <Col span={24} style={{ textAlign: 'center', padding: 60 }}>
            <Text type="secondary">加载中，请等待...（无骨架屏，用户看到空白）</Text>
          </Col>
        )}
      </Row>

      {/* 技术说明 */}
      {!loading && items.length > 0 && (
        <Card size="small" title="图片懒加载 + CLS 防抖技术说明">
          <Row gutter={16}>
            {[
              ['IntersectionObserver', '监听图片容器是否进入视口，进入后才设置 src 开始下载'],
              ['宽高比占位', 'padding-bottom = aspect_ratio × 100%，图片加载前撑开同等高度，防 CLS'],
              ['CLS（累积布局偏移）', 'Core Web Vitals 指标，图片加载时不应让其他内容跳动'],
              ['渐显动画', 'opacity: 0 → 1 过渡，图片加载完成后平滑显示，无突兀感'],
              ['rootMargin: 100px', '提前 100px 触发加载，用户滑到前图片已就绪，无白屏'],
              ['骨架屏', '用灰色方块预占位，让用户感知到"内容正在来"，减少焦虑感'],
            ].map(([k, v]) => (
              <Col span={12} key={k} style={{ marginBottom: 8 }}>
                <Tag style={{ marginBottom: 3 }}>{k}</Tag>
                <br /><Text type="secondary" style={{ fontSize: 12 }}>{v}</Text>
              </Col>
            ))}
          </Row>
        </Card>
      )}
    </Space>
  );
}

export default function SkeletonPage() {
  return <SceneShell title="骨架屏 + 图片懒加载" icon="🖼️" demo={<Demo />} doc={doc} steps={steps} />;
}
