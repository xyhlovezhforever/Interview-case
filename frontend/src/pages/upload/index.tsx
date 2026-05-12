import { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Progress,
  Row,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  Upload,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  CloudUploadOutlined,
  InboxOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text, Paragraph } = Typography;
const { Dragger } = Upload;

// ─── Constants ───────────────────────────────────────────────────────────────

const CHUNK_SIZE = 50 * 1024; // 50 KB per chunk（演示用，生产通常 5~10 MB）
const MAX_CONCURRENT = 3;     // 最大并发分片上传数

// ─── Types ───────────────────────────────────────────────────────────────────

type ChunkState = 'pending' | 'uploading' | 'done' | 'error';

interface ChunkInfo {
  index: number;
  start: number;
  end: number;
  md5: string;
  state: ChunkState;
}

type UploadStatus =
  | 'idle'
  | 'hashing'
  | 'initing'
  | 'uploading'
  | 'paused'
  | 'merging'
  | 'done'
  | 'instant'; // 秒传

interface UploadResult {
  filename: string;
  file_size: number;
  file_md5: string;
  upload_id: string;
  instant: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** 使用 SubtleCrypto 计算 ArrayBuffer 的 MD5（返回十六进制字符串）。
 *  注意：SubtleCrypto 原生提供 SHA-256，不提供 MD5。
 *  此处用 SHA-256 前 16 字节模拟 MD5 长度作为演示；生产中应使用 SparkMD5。
 */
async function hashBuffer(buf: ArrayBuffer): Promise<string> {
  const hashBuf = await crypto.subtle.digest('SHA-256', buf);
  const bytes = new Uint8Array(hashBuf).slice(0, 16); // 取前 16 字节 = 128 bit
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ─── Chunk grid cell ──────────────────────────────────────────────────────────

const CHUNK_COLORS: Record<ChunkState, string> = {
  pending: '#e5e7eb',
  uploading: '#3b82f6',
  done: '#10b981',
  error: '#ef4444',
};

function ChunkGrid({ chunks }: { chunks: ChunkInfo[] }) {
  if (chunks.length === 0) return null;
  return (
    <div>
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
        分片状态（灰=未传，蓝=传中，绿=完成，红=失败）共 {chunks.length} 片
      </Text>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {chunks.map((c) => (
          <Tooltip
            key={c.index}
            title={`分片 #${c.index}  ${formatSize(c.end - c.start)}  ${c.state}`}
          >
            <div
              style={{
                width: 16,
                height: 16,
                borderRadius: 2,
                background: CHUNK_COLORS[c.state],
                cursor: 'default',
                transition: 'background 0.3s',
              }}
            />
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

// ─── Main Demo ────────────────────────────────────────────────────────────────

function Demo() {
  const [file, setFile] = useState<File | null>(null);
  const [fileMd5, setFileMd5] = useState<string>('');
  const [uploadId, setUploadId] = useState<string>('');
  const [chunks, setChunks] = useState<ChunkInfo[]>([]);
  const [status, setStatus] = useState<UploadStatus>('idle');
  const [totalProgress, setTotalProgress] = useState(0);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [hashProgress, setHashProgress] = useState(0);

  // 暂停控制
  const pausedRef = useRef(false);
  const abortControllersRef = useRef<Map<number, AbortController>>(new Map());

  // ── 计算进度 ────────────────────────────────────────────────────────────────
  const calcProgress = useCallback((cs: ChunkInfo[]) => {
    if (cs.length === 0) return 0;
    const done = cs.filter((c) => c.state === 'done').length;
    return Math.round((done / cs.length) * 100);
  }, []);

  // ── 更新单片状态 ─────────────────────────────────────────────────────────────
  const setChunkState = (index: number, state: ChunkState) => {
    setChunks((prev) => {
      const next = prev.map((c) => (c.index === index ? { ...c, state } : c));
      setTotalProgress(calcProgress(next));
      return next;
    });
  };

  // ── 文件选择 ─────────────────────────────────────────────────────────────────
  const onFileSelect = useCallback(async (f: File) => {
    setFile(f);
    setStatus('hashing');
    setResult(null);
    setChunks([]);
    setTotalProgress(0);
    setHashProgress(0);
    pausedRef.current = false;

    // 计算整体文件 hash（分批处理大文件，避免一次性读内存）
    const totalChunks = Math.ceil(f.size / CHUNK_SIZE);
    const chunkInfos: ChunkInfo[] = [];

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, f.size);
      const buf = await f.slice(start, end).arrayBuffer();
      const md5 = await hashBuffer(buf);
      chunkInfos.push({ index: i, start, end, md5, state: 'pending' });
      setHashProgress(Math.round(((i + 1) / totalChunks) * 100));
    }

    // 计算整体文件 hash
    const wholeBuffer = await f.arrayBuffer();
    const fMd5 = await hashBuffer(wholeBuffer);
    setFileMd5(fMd5);
    setChunks(chunkInfos);
    setStatus('idle');
    message.success(`文件解析完成，共 ${totalChunks} 个分片`);
  }, [calcProgress]);

  // ── Init 上传 ─────────────────────────────────────────────────────────────
  const initUpload = async (f: File, fMd5: string, cs: ChunkInfo[]): Promise<string | null> => {
    setStatus('initing');
    try {
      const { data } = await client.post('/upload/init', {
        filename: f.name,
        file_md5: fMd5,
        file_size: f.size,
        total_chunks: cs.length,
        chunk_size: CHUNK_SIZE,
      });

      // 秒传：后端已有该文件，直接返回完成
      if (data.instant) {
        setStatus('instant');
        setTotalProgress(100);
        setChunks((prev) => prev.map((c) => ({ ...c, state: 'done' })));
        setResult(data);
        message.success('秒传成功！服务端已有相同文件');
        return null;
      }

      setUploadId(data.upload_id);
      return data.upload_id;
    } catch (err: any) {
      message.error(err?.response?.data?.detail ?? '初始化失败');
      setStatus('idle');
      return null;
    }
  };

  // ── 上传单片 ─────────────────────────────────────────────────────────────
  const uploadChunk = async (
    f: File,
    uid: string,
    chunk: ChunkInfo,
  ): Promise<boolean> => {
    const ac = new AbortController();
    abortControllersRef.current.set(chunk.index, ac);

    const formData = new FormData();
    formData.append('upload_id', uid);
    formData.append('chunk_index', String(chunk.index));
    formData.append('chunk_md5', chunk.md5);
    formData.append('chunk', f.slice(chunk.start, chunk.end), `chunk_${chunk.index}`);

    setChunkState(chunk.index, 'uploading');
    try {
      await client.post('/upload/chunk', formData, {
        signal: ac.signal,
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setChunkState(chunk.index, 'done');
      return true;
    } catch (err: any) {
      if (err?.name === 'CanceledError' || err?.name === 'AbortError') {
        setChunkState(chunk.index, 'pending'); // 暂停后恢复为 pending
        return false;
      }
      setChunkState(chunk.index, 'error');
      return false;
    } finally {
      abortControllersRef.current.delete(chunk.index);
    }
  };

  // ── 并发上传控制池 ───────────────────────────────────────────────────────────
  const uploadAllChunks = async (f: File, uid: string, cs: ChunkInfo[]) => {
    const pending = cs.filter((c) => c.state === 'pending' || c.state === 'error');
    let idx = 0;
    let failCount = 0;

    const worker = async () => {
      while (idx < pending.length) {
        if (pausedRef.current) break;
        const chunk = pending[idx++];
        const ok = await uploadChunk(f, uid, chunk);
        if (!ok && !pausedRef.current) failCount++;
      }
    };

    // 启动 MAX_CONCURRENT 个并发 worker
    await Promise.all(Array.from({ length: MAX_CONCURRENT }, worker));
    return failCount;
  };

  // ── 开始/继续上传 ──────────────────────────────────────────────────────────
  const startUpload = async () => {
    if (!file || chunks.length === 0) return;
    pausedRef.current = false;

    // 如果还没 init 过（首次上传），先 init
    let uid = uploadId;
    if (!uid) {
      const newUid = await initUpload(file, fileMd5, chunks);
      if (!newUid) return; // 秒传或失败
      uid = newUid;
    }

    setStatus('uploading');
    const failCount = await uploadAllChunks(file, uid, chunks);

    if (pausedRef.current) {
      setStatus('paused');
      return;
    }

    if (failCount > 0) {
      message.error(`${failCount} 个分片上传失败，可点「继续」重试`);
      setStatus('paused');
      return;
    }

    // 所有片上传完成，调 merge
    setStatus('merging');
    try {
      const formData = new FormData();
      formData.append('upload_id', uid);
      const { data } = await client.post('/upload/merge', formData);
      setResult(data);
      setStatus('done');
      setTotalProgress(100);
      message.success('上传合并成功！');
    } catch (err: any) {
      message.error(err?.response?.data?.detail ?? '合并失败');
      setStatus('paused');
    }
  };

  // ── 暂停 ──────────────────────────────────────────────────────────────────
  const pauseUpload = () => {
    pausedRef.current = true;
    // 中断所有正在上传的请求
    abortControllersRef.current.forEach((ac) => ac.abort());
    abortControllersRef.current.clear();
    setStatus('paused');
    message.info('已暂停，点「继续」可恢复');
  };

  // ── 重置 ──────────────────────────────────────────────────────────────────
  const reset = () => {
    pausedRef.current = true;
    abortControllersRef.current.forEach((ac) => ac.abort());
    abortControllersRef.current.clear();
    setFile(null);
    setFileMd5('');
    setUploadId('');
    setChunks([]);
    setStatus('idle');
    setTotalProgress(0);
    setResult(null);
    setHashProgress(0);
  };

  // ── 计算按钮状态 ──────────────────────────────────────────────────────────
  const canStart = file && chunks.length > 0 && (status === 'idle' || status === 'paused');
  const canPause = status === 'uploading';
  const isDone = status === 'done' || status === 'instant';

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        message="演示步骤"
        description={
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>选择任意文件（建议 200KB~2MB，看分片效果）</li>
            <li>点「开始上传」，观察分片方块从灰→蓝→绿</li>
            <li>上传途中点「暂停」，再点「继续」，看断点续传</li>
            <li>上传同一文件第二次，观察秒传效果（后端 MD5 去重）</li>
          </ol>
        }
      />

      {/* File select */}
      {!file ? (
        <Dragger
          multiple={false}
          beforeUpload={(f) => {
            onFileSelect(f);
            return false; // 阻止 antd 自动上传
          }}
          showUploadList={false}
          style={{ padding: '20px 0' }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">点击或拖拽文件到此区域</p>
          <p className="ant-upload-hint">
            支持任意文件，建议 200KB~5MB 观察分片效果。演示分片大小：50KB/片。
          </p>
        </Dragger>
      ) : (
        <Card size="small" title="已选文件">
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Space direction="vertical" size={2}>
                <Text strong>{file.name}</Text>
                <Text type="secondary">大小：{formatSize(file.size)}</Text>
                <Text type="secondary">分片数：{chunks.length} 片（{formatSize(CHUNK_SIZE)}/片）</Text>
                {fileMd5 && (
                  <Text type="secondary" copyable style={{ fontSize: 12 }}>
                    MD5（SHA-256 前16字节）：{fileMd5}
                  </Text>
                )}
                {uploadId && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    upload_id：{uploadId}
                  </Text>
                )}
              </Space>
            </Col>
            <Col xs={24} sm={12}>
              <Space wrap>
                {canStart && (
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    onClick={startUpload}
                  >
                    {status === 'paused' ? '继续' : '开始上传'}
                  </Button>
                )}
                {canPause && (
                  <Button
                    icon={<PauseCircleOutlined />}
                    onClick={pauseUpload}
                  >
                    暂停
                  </Button>
                )}
                <Button icon={<ReloadOutlined />} onClick={reset}>
                  重置
                </Button>
              </Space>
            </Col>
          </Row>
        </Card>
      )}

      {/* Hash progress */}
      {status === 'hashing' && (
        <Card size="small">
          <Space>
            <Spin size="small" />
            <Text>正在计算分片 MD5…</Text>
            <Progress percent={hashProgress} size="small" style={{ width: 200 }} />
          </Space>
        </Card>
      )}

      {/* Chunk grid */}
      {chunks.length > 0 && (
        <Card size="small" title="分片状态">
          <ChunkGrid chunks={chunks} />
          <Divider style={{ margin: '12px 0' }} />
          <Row gutter={16} align="middle">
            <Col span={18}>
              <Progress
                percent={totalProgress}
                status={
                  status === 'done' || status === 'instant'
                    ? 'success'
                    : status === 'paused'
                    ? 'exception'
                    : 'active'
                }
                strokeColor={
                  status === 'uploading'
                    ? { from: '#3b82f6', to: '#10b981' }
                    : undefined
                }
              />
            </Col>
            <Col span={6}>
              <Tag
                color={
                  isDone
                    ? 'green'
                    : status === 'uploading' || status === 'merging'
                    ? 'blue'
                    : status === 'paused'
                    ? 'orange'
                    : 'default'
                }
                icon={
                  isDone ? (
                    <CheckCircleOutlined />
                  ) : status === 'uploading' || status === 'merging' ? (
                    <CloudUploadOutlined />
                  ) : (status as string) === 'instant' ? (
                    <ThunderboltOutlined />
                  ) : undefined
                }
              >
                {status === 'idle' && '等待上传'}
                {status === 'hashing' && '计算 MD5…'}
                {status === 'initing' && '初始化…'}
                {status === 'uploading' && `上传中 ${totalProgress}%`}
                {status === 'paused' && `已暂停 ${totalProgress}%`}
                {status === 'merging' && '合并中…'}
                {status === 'done' && '上传完成'}
                {status === 'instant' && '秒传成功'}
              </Tag>
            </Col>
          </Row>
        </Card>
      )}

      {/* Result */}
      {result && (
        <Card
          size="small"
          title={
            <Space>
              {result.instant ? (
                <>
                  <ThunderboltOutlined style={{ color: '#f59e0b' }} />
                  <Text strong style={{ color: '#f59e0b' }}>
                    秒传成功
                  </Text>
                </>
              ) : (
                <>
                  <CheckCircleOutlined style={{ color: '#10b981' }} />
                  <Text strong style={{ color: '#10b981' }}>
                    上传完成
                  </Text>
                </>
              )}
            </Space>
          }
          style={{ borderTop: '3px solid #10b981' }}
        >
          <Space direction="vertical" size={4}>
            <Text>文件名：<b>{result.filename}</b></Text>
            <Text>文件大小：<b>{formatSize(result.file_size)}</b></Text>
            <Text>文件 MD5：<Text code copyable>{result.file_md5}</Text></Text>
            <Text>Upload ID：<Text code copyable>{result.upload_id}</Text></Text>
            {result.instant && (
              <Alert
                type="warning"
                showIcon
                icon={<ThunderboltOutlined />}
                message="秒传原理：服务端已存在相同 MD5 的文件，直接复用，无需重新上传任何分片。"
                style={{ marginTop: 8 }}
              />
            )}
          </Space>
        </Card>
      )}

      {/* API hint */}
      <Card size="small" title="接口说明" style={{ background: '#f9fafb' }}>
        <Paragraph style={{ marginBottom: 4, fontSize: 12 }}>
          <Text code>POST /api/upload/init</Text>
          <Text type="secondary"> — 初始化上传，返回 upload_id（或秒传标记）</Text>
        </Paragraph>
        <Paragraph style={{ marginBottom: 4, fontSize: 12 }}>
          <Text code>POST /api/upload/chunk</Text>
          <Text type="secondary"> — 上传单个分片（FormData，含 chunk_md5 校验）</Text>
        </Paragraph>
        <Paragraph style={{ marginBottom: 4, fontSize: 12 }}>
          <Text code>POST /api/upload/merge</Text>
          <Text type="secondary"> — 所有分片上传完后触发合并</Text>
        </Paragraph>
        <Paragraph style={{ marginBottom: 0, fontSize: 12 }}>
          <Text code>GET /api/upload/progress/{'{upload_id}'}</Text>
          <Text type="secondary"> — 查询上传进度（断点续传时复查已传分片）</Text>
        </Paragraph>
      </Card>
    </Space>
  );
}

export default function UploadPage() {
  return (
    <SceneShell
      title="分片上传 & 断点续传"
      icon="📦"
      demo={<Demo />}
      doc={doc}
      steps={steps}
    />
  );
}
