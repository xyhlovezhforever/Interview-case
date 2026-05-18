import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, Card, Col, Form, Input, InputNumber, Row,
  Space, Statistic, Table, Tag, Tooltip, Typography, message,
} from 'antd';
import {
  CopyOutlined, DeleteOutlined, LinkOutlined,
  ReloadOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface ShortLink {
  slug: string;
  url: string;
  clicks: number;
  created_at: number;
  ttl_seconds: number | null;
  ttl_remain: number | null;
}

function Demo() {
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm();

  const fetchLinks = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await client.get<{ links: ShortLink[] }>('/shortlink/list');
      setLinks(data.links);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchLinks(); }, [fetchLinks]);

  const shorten = async (values: any) => {
    setSubmitting(true);
    try {
      const { data } = await client.post('/shortlink/shorten', {
        url: values.url,
        custom_slug: values.custom_slug || null,
        ttl_seconds: values.ttl_seconds || null,
      });
      message.success(`短链已生成：/api/shortlink/r/${data.slug}`);
      form.resetFields(['custom_slug', 'ttl_seconds']);
      fetchLinks();
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '生成失败');
    } finally {
      setSubmitting(false);
    }
  };

  const deleteLink = async (slug: string) => {
    try {
      await client.delete(`/shortlink/${slug}`);
      message.success(`已删除 ${slug}`);
      fetchLinks();
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '删除失败');
    }
  };

  const copyLink = (slug: string) => {
    const url = `${window.location.origin}/api/shortlink/r/${slug}`;
    navigator.clipboard.writeText(url).then(() => message.success('已复制'));
  };

  const visitLink = (slug: string) => {
    window.open(`/api/shortlink/r/${slug}`, '_blank');
  };

  const columns = [
    {
      title: 'Slug', dataIndex: 'slug', width: 100,
      render: (s: string) => <Text code style={{ fontSize: 12 }}>{s}</Text>,
    },
    {
      title: '目标 URL', dataIndex: 'url', ellipsis: true,
      render: (u: string) => (
        <Text type="secondary" style={{ fontSize: 12 }} ellipsis>
          <a href={u} target="_blank" rel="noreferrer">{u}</a>
        </Text>
      ),
    },
    {
      title: '点击', dataIndex: 'clicks', width: 70,
      render: (n: number) => <Tag color={n > 0 ? 'blue' : 'default'}>{n}</Tag>,
    },
    {
      title: 'TTL', width: 90,
      render: (_: any, r: ShortLink) => r.ttl_remain !== null
        ? <Tag color={r.ttl_remain > 60 ? 'green' : 'red'}>{r.ttl_remain}s</Tag>
        : <Tag color="default">永久</Tag>,
    },
    {
      title: '操作', width: 120,
      render: (_: any, r: ShortLink) => (
        <Space>
          <Tooltip title="访问（302 重定向）">
            <Button size="small" icon={<LinkOutlined />} onClick={() => visitLink(r.slug)} />
          </Tooltip>
          <Tooltip title="复制短链">
            <Button size="small" icon={<CopyOutlined />} onClick={() => copyLink(r.slug)} />
          </Tooltip>
          <Tooltip title="删除">
            <Button size="small" danger icon={<DeleteOutlined />} onClick={() => deleteLink(r.slug)} />
          </Tooltip>
        </Space>
      ),
    },
  ];

  const totalClicks = links.reduce((s, l) => s + l.clicks, 0);

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="演示步骤"
        description={
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>填入长 URL，生成短链（可自定义 slug 或设 TTL）</li>
            <li>点「访问」按钮，触发 302 重定向，点击数 +1</li>
            <li>多次点击同一短链，观察点击计数增长</li>
            <li>设置 TTL 的短链过期后访问返回 410 Gone</li>
          </ol>
        }
      />

      <Row gutter={16}>
        <Col span={6}><Card size="small"><Statistic title="短链总数" value={links.length} /></Card></Col>
        <Col span={6}><Card size="small"><Statistic title="总点击数" value={totalClicks} valueStyle={{ color: '#4f46e5' }} /></Card></Col>
        <Col span={12}>
          <Card size="small" title="slug 生成原理（base62）">
            <Text type="secondary" style={{ fontSize: 12 }}>
              URL + timestamp → MD5 → 取 hash 整数 → base62 编码取前 6 位
              <br />62⁶ = 56,800,235,584（约 570 亿）个唯一短链
            </Text>
          </Card>
        </Col>
      </Row>

      <Card size="small" title="生成短链">
        <Form form={form} layout="inline" onFinish={shorten}>
          <Form.Item name="url" rules={[{ required: true, message: '请输入 URL' },
            { type: 'url', message: '请输入合法 URL（含 http://）' }]}>
            <Input placeholder="https://example.com/very/long/path?foo=bar" style={{ width: 340 }} prefix={<LinkOutlined />} />
          </Form.Item>
          <Form.Item name="custom_slug">
            <Input placeholder="自定义 slug（选填，3~20 位）" style={{ width: 180 }} />
          </Form.Item>
          <Form.Item name="ttl_seconds">
            <InputNumber placeholder="TTL 秒（选填）" min={10} max={3600} style={{ width: 140 }} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" loading={submitting} icon={<ThunderboltOutlined />}>
              生成短链
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Card
        size="small"
        title={`短链列表（${links.length} 条，按点击量排序）`}
        extra={<Button size="small" icon={<ReloadOutlined />} onClick={fetchLinks} loading={loading}>刷新</Button>}
      >
        <Table
          size="small"
          dataSource={links}
          rowKey="slug"
          columns={columns}
          pagination={false}
          loading={loading}
          locale={{ emptyText: '暂无短链，填写上方表单生成' }}
        />
      </Card>

      <Card size="small" title="生产扩展方案">
        <Row gutter={16}>
          {[
            ['布隆过滤器', '快速判断 slug 是否存在，避免穿透 DB'],
            ['分布式 ID', '雪花算法保证 slug 全局唯一，无冲突重试'],
            ['MySQL 持久化', 'Redis 做缓存，DB 做持久化，TTL 用 expired_at 字段'],
            ['自定义域名', '短链服务单独部署，绑定 t.co / bit.ly 风格域名'],
          ].map(([k, v]) => (
            <Col span={6} key={k}>
              <div style={{ fontSize: 12 }}>
                <Tag style={{ marginBottom: 4 }}>{k}</Tag>
                <br /><Text type="secondary">{v}</Text>
              </div>
            </Col>
          ))}
        </Row>
      </Card>
    </Space>
  );
}

export default function ShortLinkPage() {
  return <SceneShell title="短链接系统" icon="🔗" demo={<Demo />} doc={doc} steps={steps} />;
}
