import { useState } from 'react';
import {
  Alert, Button, Card, Col, Divider, Row, Space, Table, Tag, Tabs,
  Typography, Upload, message,
} from 'antd';
import {
  CloudDownloadOutlined, FileExcelOutlined, FileOutlined,
  ImportOutlined, UploadOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface ImportResult {
  total: number;
  success: number;
  error_count: number;
  errors: string[];
  preview: Record<string, any>[];
  message: string;
}

// ─── 导出区 ───────────────────────────────────────────────────────────────────

function ExportPanel() {
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  const download = async (url: string, filename: string, key: string) => {
    setLoading(l => ({ ...l, [key]: true }));
    try {
      const resp = await client.get(url, { responseType: 'blob' });
      const blob = new Blob([resp.data]);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
      message.success(`已下载 ${filename}`);
    } catch {
      message.error('下载失败');
    } finally {
      setLoading(l => ({ ...l, [key]: false }));
    }
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon
        message="导出演示：后端用 StreamingResponse 流式输出，不占用服务器内存，适合大文件。"
      />
      <Row gutter={16}>
        {[
          {
            key: 'csv', title: 'CSV 导出', icon: <FileExcelOutlined style={{ color: '#10b981' }} />,
            desc: '100 条员工数据，UTF-8 BOM（兼容 Excel 中文），StreamingResponse 逐行写出',
            btnLabel: '下载 CSV（100 条）', url: '/dataio/export/csv', filename: 'employees.csv',
          },
          {
            key: 'json', title: 'JSON 导出', icon: <FileOutlined style={{ color: '#3b82f6' }} />,
            desc: 'Streaming JSON，逐行 yield，内存占用恒定，无论数据量多大',
            btnLabel: '下载 JSON（100 条）', url: '/dataio/export/json', filename: 'employees.json',
          },
          {
            key: 'tpl', title: 'CSV 模板', icon: <FileExcelOutlined style={{ color: '#f59e0b' }} />,
            desc: '带表头 + 一行示例，用户填写后上传导入，减少格式错误',
            btnLabel: '下载模板', url: '/dataio/template', filename: 'employee_template.csv',
          },
        ].map(item => (
          <Col span={8} key={item.key}>
            <Card size="small" title={<Space>{item.icon}{item.title}</Space>}>
              <Text type="secondary" style={{ fontSize: 12, display: 'block', minHeight: 40 }}>{item.desc}</Text>
              <Button
                block style={{ marginTop: 12 }}
                icon={<CloudDownloadOutlined />}
                loading={loading[item.key]}
                onClick={() => download(item.url, item.filename, item.key)}
              >
                {item.btnLabel}
              </Button>
            </Card>
          </Col>
        ))}
      </Row>
    </Space>
  );
}

// ─── 导入区 ───────────────────────────────────────────────────────────────────

function ImportPanel() {
  const [result, setResult] = useState<ImportResult | null>(null);
  const [loading, setLoading] = useState(false);

  const handleUpload = async (file: File, type: 'csv' | 'json') => {
    setLoading(true);
    setResult(null);
    const formData = new FormData();
    formData.append('file', file);
    try {
      const { data } = await client.post<ImportResult>(`/dataio/import/${type}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResult(data);
      if (data.error_count === 0) {
        message.success(data.message);
      } else {
        message.warning(data.message);
      }
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '上传失败');
    } finally {
      setLoading(false);
    }
  };

  const previewColumns = result?.preview[0]
    ? Object.keys(result.preview[0]).map(k => ({
        title: k, dataIndex: k, key: k, ellipsis: true,
        render: (v: any) => <Text style={{ fontSize: 12 }}>{String(v)}</Text>,
      }))
    : [];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon
        message="导入演示：逐行校验（部门合法性、手机格式、金额范围），返回成功数 + 错误明细。"
      />
      <Row gutter={16}>
        <Col span={12}>
          <Card size="small" title={<Space><ImportOutlined />上传 CSV</Space>}>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
              先下载左侧「CSV 模板」，填写数据后上传。支持 UTF-8 / GBK 编码。
            </Text>
            <Upload
              accept=".csv"
              showUploadList={false}
              beforeUpload={(f) => { handleUpload(f, 'csv'); return false; }}
            >
              <Button loading={loading} icon={<UploadOutlined />} block>选择 CSV 文件</Button>
            </Upload>
          </Card>
        </Col>
        <Col span={12}>
          <Card size="small" title={<Space><ImportOutlined />上传 JSON</Space>}>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
              JSON 数组格式，或 {'{'}data: [...]{'}'} 格式，字段同 CSV 模板。
            </Text>
            <Upload
              accept=".json"
              showUploadList={false}
              beforeUpload={(f) => { handleUpload(f, 'json'); return false; }}
            >
              <Button loading={loading} icon={<UploadOutlined />} block>选择 JSON 文件</Button>
            </Upload>
          </Card>
        </Col>
      </Row>

      {result && (
        <Card size="small" title="导入结果">
          <Row gutter={16} style={{ marginBottom: 12 }}>
            {[
              { label: '总行数', value: result.total, color: '#4f46e5' },
              { label: '成功', value: result.success, color: '#10b981' },
              { label: '失败', value: result.error_count, color: result.error_count > 0 ? '#ef4444' : '#9ca3af' },
            ].map(({ label, value, color }) => (
              <Col span={8} key={label}>
                <Card size="small" style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 24, fontWeight: 700, color }}>{value}</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>{label}</div>
                </Card>
              </Col>
            ))}
          </Row>

          {result.errors.length > 0 && (
            <>
              <Divider orientation="left" plain style={{ fontSize: 12 }}>错误明细（最多 20 条）</Divider>
              {result.errors.map((e, i) => (
                <Tag key={i} color="red" style={{ marginBottom: 4, display: 'block', fontSize: 12 }}>{e}</Tag>
              ))}
            </>
          )}

          {result.preview.length > 0 && (
            <>
              <Divider orientation="left" plain style={{ fontSize: 12 }}>成功数据预览（前 5 条）</Divider>
              <Table
                size="small"
                dataSource={result.preview}
                columns={previewColumns}
                rowKey={(_, i) => String(i)}
                pagination={false}
                scroll={{ x: true }}
              />
            </>
          )}
        </Card>
      )}
    </Space>
  );
}

// ─── 主页面 ───────────────────────────────────────────────────────────────────

function Demo() {
  return (
    <Tabs items={[
      { key: 'export', label: '📤 数据导出', children: <ExportPanel /> },
      { key: 'import', label: '📥 数据导入', children: <ImportPanel /> },
    ]} />
  );
}

export default function DataIOPage() {
  return <SceneShell title="数据导入导出" icon="📊" demo={<Demo />} doc={doc} steps={steps} />;
}
