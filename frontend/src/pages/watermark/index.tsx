import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Input, Space, Tabs, Tag, Typography, Upload, message } from 'antd';
import { DeleteOutlined, DownloadOutlined, EyeOutlined, FileImageOutlined, FilePdfOutlined, UploadOutlined } from '@ant-design/icons';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import { installWatermark } from './mutation-guard';
import { embedWatermark, extractWatermark } from './lsb';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text, Paragraph } = Typography;

// ─── 子区 A：可见水印 + 防删除 ───────────────────────────────────────────────
function VisibleWatermark() {
  const { user } = useAuthStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<string>('');
  const watermarkText = `${user?.display_name || user?.username || 'anonymous'}\n${new Date().toLocaleDateString()}`;

  useEffect(() => {
    if (!containerRef.current) return;
    const uninstall = installWatermark(containerRef.current, { text: watermarkText });
    return uninstall;
  }, [watermarkText]);

  const tryDelete = () => {
    const root = containerRef.current;
    if (!root) return;
    const wm = root.querySelector('[data-watermark-id]');
    if (wm) {
      wm.remove();
      setTip('已删除水印 DOM 节点 → MutationObserver 会在下一帧自动重建');
      setTimeout(() => setTip(''), 2500);
    } else {
      setTip('当前没找到水印节点');
    }
  };

  return (
    <Card size="small" title="可见水印 + 防删除（MutationObserver）" extra={<Tag color="purple">DOM 守卫</Tag>}>
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="水印内容来自当前登录用户。试着用 Devtools 删除右侧 [data-watermark-id] 节点，或点下面按钮，看会不会自动重建。"
        />
        <Space>
          <Button icon={<DeleteOutlined />} onClick={tryDelete}>试着删除水印</Button>
          <Text type="secondary" style={{ fontSize: 12 }}>{tip}</Text>
        </Space>
        <div
          ref={containerRef}
          style={{
            height: 320,
            border: '1px dashed #d1d5db',
            background: '#fff',
            padding: 24,
            overflow: 'auto',
          }}
        >
          <Paragraph>
            <Text strong style={{ fontSize: 16 }}>📄 模拟机密文档</Text>
          </Paragraph>
          <Paragraph>
            这一区域演示带防删水印的内容。水印是用 Canvas 生成的 PNG，作为绝对定位 div 的
            <Text code>background-image</Text> 平铺渲染。
          </Paragraph>
          <Paragraph>
            背后挂着一个 <Text code>MutationObserver</Text>，监听水印宿主和水印节点本身的
            <Text code>childList</Text> / <Text code>attributes</Text> 变化。一旦节点被删
            除/隐藏，立刻重建。
          </Paragraph>
          <Paragraph type="secondary" style={{ fontSize: 12 }}>
            ⚠️ 这只能拦小白。真正的防泄密必须叠加：盲水印 + 服务端审计 + 业务侧不让导出原图。
          </Paragraph>
        </div>
      </Space>
    </Card>
  );
}

// ─── 子区 B：盲水印（LSB） ────────────────────────────────────────────────────
function BlindWatermark() {
  const { user } = useAuthStore();
  const [originalUrl, setOriginalUrl] = useState<string>('');
  const [watermarkedUrl, setWatermarkedUrl] = useState<string>('');
  const [decoded, setDecoded] = useState<string>('');
  const [payload, setPayload] = useState<string>('');

  useEffect(() => {
    if (user) setPayload(`uid=${user.id};user=${user.username};t=${Date.now()}`);
  }, [user]);

  const beforeUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const url = e.target?.result as string;
      setOriginalUrl(url);
      setWatermarkedUrl('');
      setDecoded('');
    };
    reader.readAsDataURL(file);
    return false;
  };

  const doEmbed = async () => {
    if (!originalUrl) {
      message.warning('请先选择图片');
      return;
    }
    try {
      const img = await loadImage(originalUrl);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      embedWatermark(data, payload);
      ctx.putImageData(data, 0, 0);
      const out = canvas.toDataURL('image/png'); // 必须 PNG 无损
      setWatermarkedUrl(out);
      message.success('已嵌入盲水印（导出 PNG 才能保留）');
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const doDecode = async (url: string) => {
    if (!url) {
      message.warning('没有可解码的图片');
      return;
    }
    try {
      const img = await loadImage(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const text = extractWatermark(data);
      setDecoded(text);
      message.success('解码成功');
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const downloadPng = (url: string, name = 'watermarked.png') => {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  };

  return (
    <Card size="small" title="Canvas 盲水印（LSB 隐写）" extra={<Tag color="cyan">肉眼不可见</Tag>}>
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="选一张图片 → 嵌入水印 → 下载 PNG → 把 PNG 重新上传到「解码」处，能还原出原字符串。JPEG 压缩会丢失。"
        />
        <Space wrap>
          <Upload accept="image/*" showUploadList={false} beforeUpload={beforeUpload}>
            <Button icon={<UploadOutlined />}>选择图片</Button>
          </Upload>
          <Input
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            placeholder="要嵌入的字符串"
            style={{ width: 320 }}
          />
          <Button type="primary" onClick={doEmbed} disabled={!originalUrl}>嵌入水印</Button>
          {watermarkedUrl && (
            <>
              <Button icon={<DownloadOutlined />} onClick={() => downloadPng(watermarkedUrl)}>下载 PNG</Button>
              <Button icon={<EyeOutlined />} onClick={() => doDecode(watermarkedUrl)}>解码本图</Button>
            </>
          )}
        </Space>
        <Space align="start" size={16} style={{ width: '100%' }}>
          <div style={{ flex: 1 }}>
            <Text strong>原图</Text>
            <div style={{ border: '1px dashed #d1d5db', minHeight: 160, marginTop: 6, padding: 8, background: '#fafafa' }}>
              {originalUrl ? <img src={originalUrl} style={{ maxWidth: '100%', maxHeight: 240 }} /> : <Text type="secondary">未选择</Text>}
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <Text strong>含水印图（肉眼应看不出差别）</Text>
            <div style={{ border: '1px dashed #d1d5db', minHeight: 160, marginTop: 6, padding: 8, background: '#fafafa' }}>
              {watermarkedUrl ? <img src={watermarkedUrl} style={{ maxWidth: '100%', maxHeight: 240 }} /> : <Text type="secondary">点「嵌入水印」</Text>}
            </div>
          </div>
        </Space>
        {decoded && (
          <Alert type="success" message="解码结果" description={<Text code copyable>{decoded}</Text>} />
        )}
        <details>
          <summary style={{ cursor: 'pointer', color: '#6b7280' }}>
            🔎 解码任意上传的 PNG（验证盲水印还在）
          </summary>
          <Upload
            accept="image/png"
            showUploadList={false}
            beforeUpload={(file) => {
              const r = new FileReader();
              r.onload = (e) => doDecode(e.target?.result as string);
              r.readAsDataURL(file);
              return false;
            }}
          >
            <Button style={{ marginTop: 8 }} icon={<UploadOutlined />}>上传 PNG 解码</Button>
          </Upload>
        </details>
      </Space>
    </Card>
  );
}

// ─── 子区 C：导出含水印 PNG / PDF ──────────────────────────────────────────
function ExportWatermark() {
  const { user } = useAuthStore();
  const exportRef = useRef<HTMLDivElement>(null);

  const text = `${user?.display_name || user?.username || 'anonymous'} · ${new Date().toLocaleDateString()}`;

  const captureCanvas = async (): Promise<HTMLCanvasElement> => {
    if (!exportRef.current) throw new Error('未找到导出区域');
    const canvas = await html2canvas(exportRef.current, { background: '#fff', scale: 2 } as any);
    // 叠加水印（不修改 DOM）
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#374151';
    ctx.font = `${28 * 2}px sans-serif`;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((-22 * Math.PI) / 180);
    const tileW = 360 * 2;
    const tileH = 220 * 2;
    const cols = Math.ceil(canvas.width / tileW) + 2;
    const rows = Math.ceil(canvas.height / tileH) + 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let r = -rows; r < rows; r++) {
      for (let c = -cols; c < cols; c++) {
        ctx.fillText(text, c * tileW, r * tileH);
      }
    }
    ctx.restore();
    return canvas;
  };

  const exportPng = async () => {
    try {
      const canvas = await captureCanvas();
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `report-${Date.now()}.png`;
      a.click();
      message.success('已下载 PNG');
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const exportPdf = async () => {
    try {
      const canvas = await captureCanvas();
      const pdf = new jsPDF({
        orientation: canvas.width > canvas.height ? 'l' : 'p',
        unit: 'pt',
        format: [canvas.width, canvas.height],
      });
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, canvas.width, canvas.height);
      pdf.save(`report-${Date.now()}.pdf`);
      message.success('已下载 PDF');
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <Card size="small" title="导出含水印（html2canvas + jsPDF）" extra={<Tag color="gold">报表场景</Tag>}>
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="把页面上一块 DOM 用 html2canvas 截成 Canvas，叠加水印后导出为 PNG / PDF。常见于报表、订单、合同导出。"
        />
        <Space>
          <Button type="primary" icon={<FileImageOutlined />} onClick={exportPng}>导出含水印 PNG</Button>
          <Button icon={<FilePdfOutlined />} onClick={exportPdf}>导出含水印 PDF</Button>
        </Space>
        <div
          ref={exportRef}
          style={{
            border: '1px solid #e5e7eb',
            borderRadius: 8,
            padding: 24,
            background: '#fff',
          }}
        >
          <Typography>
            <h2 style={{ marginTop: 0 }}>📊 2025 Q1 销售周报</h2>
            <p>本周销售额 ¥1,234,567，同比增长 23%。Top 3 产品：A、B、C。</p>
            <ul>
              <li>华东区：¥520,000</li>
              <li>华南区：¥410,000</li>
              <li>华北区：¥304,567</li>
            </ul>
            <p style={{ color: '#9ca3af', fontSize: 12 }}>
              本报表自动叠加 "{text}" 作为可见水印，溯源到操作人。
            </p>
          </Typography>
        </div>
      </Space>
    </Card>
  );
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function Demo() {
  return (
    <Tabs
      defaultActiveKey="visible"
      items={[
        { key: 'visible', label: '🛡️ 可见水印 + 防删除', children: <VisibleWatermark /> },
        { key: 'blind', label: '🕵️ Canvas 盲水印 (LSB)', children: <BlindWatermark /> },
        { key: 'export', label: '📤 导出含水印 PNG/PDF', children: <ExportWatermark /> },
      ]}
    />
  );
}

export default function WatermarkPage() {
  return <SceneShell title="前端水印（三件套）" icon="🔒" demo={<Demo />} doc={doc} steps={steps} />;
}
