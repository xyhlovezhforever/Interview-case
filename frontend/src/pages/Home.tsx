import { Col, Row, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import {
  ThunderboltOutlined,
  MessageOutlined,
  SafetyCertificateOutlined,
  AppstoreOutlined,
  DashboardOutlined,
  ControlOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  BellOutlined,
  TeamOutlined,
  SafetyOutlined,
  VideoCameraOutlined,
  PictureOutlined,
  SearchOutlined,
  UnorderedListOutlined,
  ScheduleOutlined,
  LikeOutlined,
  VerticalAlignBottomOutlined,
  LinkOutlined,
  FormOutlined,
  ShoppingCartOutlined,
  BranchesOutlined,
  ImportOutlined,
  BarChartOutlined,
  LockFilled,
  FunnelPlotOutlined,
  KeyOutlined,
  CompassOutlined,
  BlockOutlined,
  DiffOutlined,
  GlobalOutlined,
  BoxPlotOutlined,
  StarOutlined,
  ArrowRightOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/store/auth';

const { Text } = Typography;

interface Scene {
  path: string;
  title: string;
  icon: React.ReactNode;
  color: string;
  bg: string;
  tagline: string;
  highlights: string[];
  permission?: string;
}

const SCENES: Scene[] = [
  {
    path: '/auth-demo',
    title: 'JWT + RBAC 鉴权',
    icon: <SafetyCertificateOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: '双 token · 角色菜单 · 接口守卫',
    highlights: ['access / refresh 双 token', 'refresh 旋转 + Redis 白名单', '细粒度权限码 + 路由守卫'],
  },
  {
    path: '/seckill',
    title: '限时秒杀',
    icon: <ThunderboltOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: 'Redis 原子扣减 · Stream 削峰',
    highlights: ['WATCH/MULTI 原子防超卖', 'Redis Stream 异步落库', '失败原因分级返回'],
    permission: 'seckill:join',
  },
  {
    path: '/chat',
    title: '实时聊天',
    icon: <MessageOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: 'WebSocket · Pub/Sub 跨进程广播',
    highlights: ['心跳保活 + 断线重连', '跨进程消息分发', '离线消息持久化'],
    permission: 'chat:send',
  },
  {
    path: '/lowcode',
    title: '低代码表单',
    icon: <AppstoreOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: 'Schema 驱动 UI · 拖拽生成',
    highlights: ['@dnd-kit 拖拽排序', '属性面板实时编辑', 'JSON Schema 持久化'],
    permission: 'lowcode:edit',
  },
  {
    path: '/dashboard',
    title: '数据大屏',
    icon: <DashboardOutlined />,
    color: '#d97706',
    bg: '#fffbeb',
    tagline: 'ECharts 多图 · SSE 实时推送',
    highlights: ['1920×1080 scale 自适应', 'SSE 每秒数据推送', '6 面板 ECharts 联动'],
    permission: 'dashboard:view',
  },
  {
    path: '/ratelimit',
    title: '分布式限流',
    icon: <ControlOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: '固定窗口 · 滑动窗口 · 令牌桶',
    highlights: ['三种算法可视化对比', 'Redis Sorted Set 滑动窗口', '令牌桶 burst 演示'],
  },
  {
    path: '/upload',
    title: '文件上传',
    icon: <CloudUploadOutlined />,
    color: '#16a34a',
    bg: '#f0fdf4',
    tagline: '分片上传 · 断点续传 · MD5 秒传',
    highlights: ['分片 MD5 完整性校验', '断点续传进度恢复', '相同文件秒传去重'],
  },
  {
    path: '/cache',
    title: '缓存设计',
    icon: <DatabaseOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: '穿透 · 击穿 · 雪崩 — 三大经典问题',
    highlights: ['空值缓存防穿透', '互斥锁防击穿', 'TTL 抖动防雪崩'],
  },
  {
    path: '/notification',
    title: '消息通知中心',
    icon: <BellOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: '站内信 · 未读红点 · SSE 实时推送',
    highlights: ['Redis HASH O(1) 未读计数', 'SSE 实时推送铃铛', '多标签页同步'],
  },
  {
    path: '/collab',
    title: '协同编辑',
    icon: <TeamOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: 'Yjs CRDT · WebSocket · 多人实时同步',
    highlights: ['Y.Text CRDT 增量同步', 'base64 WebSocket 协议', '离线-重连自动合并'],
  },
  {
    path: '/watermark',
    title: '前端水印',
    icon: <SafetyOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: 'MutationObserver · LSB 盲水印 · html2canvas',
    highlights: ['DOM 守卫防删除', 'Canvas LSB 隐写编解码', 'html2canvas 导出含水印 PDF'],
  },
  {
    path: '/webrtc',
    title: 'WebRTC 视频通话',
    icon: <VideoCameraOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: 'P2P · ICE 打洞 · 屏幕共享',
    highlights: ['信令服务器 WS 中转', 'RTCPeerConnection offer/answer', '屏幕共享 replaceTrack'],
  },
  {
    path: '/image-editor',
    title: 'Canvas 图片编辑器',
    icon: <PictureOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: '像素级滤镜 · 标注 · 撤销栈',
    highlights: ['ImageData 像素级亮度/对比度', '铅笔/箭头/文字标注', 'undo/redo 30 步快照栈'],
  },
  {
    path: '/search',
    title: '搜索自动补全',
    icon: <SearchOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: 'Trie 前缀树 · debounce · Redis 热词榜',
    highlights: ['O(m+k) 前缀搜索 Trie', '300ms 防抖减少 API 调用', 'ZSET 热词排行实时更新'],
  },
  {
    path: '/virtuallist',
    title: '虚拟列表',
    icon: <UnorderedListOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: '百万行丝滑滚动 · 只渲染可视区',
    highlights: ['DOM 节点始终 ~30 个', '按需分页拉取 + 内存缓存', '定高绝对定位虚拟化'],
  },
  {
    path: '/taskqueue',
    title: '分布式任务队列',
    icon: <ScheduleOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: 'Celery 风格 · SSE 实时进度 · 任务状态机',
    highlights: ['HTTP 202 异步接口设计', 'SSE 实时推送任务进度', '状态机 pending→running→done'],
  },
  {
    path: '/optimistic',
    title: '乐观更新',
    icon: <LikeOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: '先更新 UI，失败自动回滚',
    highlights: ['点赞即时响应，不等服务器', '100ms 内回滚演示', '幂等后端 + 状态快照'],
  },
  {
    path: '/infinitescroll',
    title: '无限滚动',
    icon: <VerticalAlignBottomOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: 'IntersectionObserver · 游标分页',
    highlights: ['哨兵元素自动触发加载', '游标分页防内容错位', '防重加载 + 竞态处理'],
  },
  {
    path: '/shortlink',
    title: '短链接系统',
    icon: <LinkOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: 'base62 · 访问统计 · TTL 过期',
    highlights: ['MD5 + base62 生成 slug', '302 重定向 + 点击计数', '自定义 slug + TTL 支持'],
  },
  {
    path: '/idempotent',
    title: '表单防重复提交',
    icon: <FormOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: '幂等 Token · Redis SETNX · 重试安全',
    highlights: ['服务端颁发幂等 token', 'SETNX 原子防并发重复', '相同 token 返回缓存结果'],
  },
  {
    path: '/cart',
    title: '电商购物车',
    icon: <ShoppingCartOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: 'localStorage + 服务端 · 合并策略',
    highlights: ['本地购物车（未登录）', '登录后自动合并，相同取大', '实时库存 & 价格校验'],
  },
  {
    path: '/dynmenu',
    title: '动态菜单权限',
    icon: <BranchesOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: '后端下发菜单树 · 按钮级权限码',
    highlights: ['角色过滤菜单节点', '按钮级 permission_code', '前端动态渲染侧边栏'],
  },
  {
    path: '/dataio',
    title: '数据导入导出',
    icon: <ImportOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: 'StreamingResponse · 逐行校验 · UTF-8 BOM',
    highlights: ['CSV/JSON 流式导出不 OOM', '导入逐行校验返回错误明细', 'UTF-8 BOM 兼容 Excel 中文'],
  },
  {
    path: '/uvcount',
    title: 'UV/PV 实时统计',
    icon: <BarChartOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: 'HyperLogLog UV · ZSet 滑动窗口 · SSE 推送',
    highlights: ['HyperLogLog 12KB 统计亿级 UV', 'ZSet 滑动窗口精确 PV', 'SSE 每 2s 实时推送'],
  },
  {
    path: '/distlock',
    title: '分布式锁',
    icon: <LockFilled />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: 'SET NX EX · Lua 原子释放 · 看门狗续期',
    highlights: ['原子加锁防死锁（NX EX）', 'Lua 脚本防误删他人锁', '并发抢锁可视化演示'],
  },
  {
    path: '/mq',
    title: '消息队列削峰',
    icon: <FunnelPlotOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: 'Redis Stream · 消费者组 · ACK + PEL',
    highlights: ['XADD 模拟洪峰入队', 'XREADGROUP 消费者组读取', 'PEL 保证消息不丢失'],
  },
  {
    path: '/pwdsecurity',
    title: '密码安全防护',
    icon: <KeyOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: '强度检测 · 防暴力破解 · TOTP 二次验证',
    highlights: ['香农熵评分 + 常见密码库', 'Redis 失败计数 + 账号锁定', 'TOTP RFC 6238 实现'],
  },
  {
    path: '/geo',
    title: '地理位置（附近的人）',
    icon: <CompassOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: 'Redis GEO · GeoHash · 范围查询',
    highlights: ['GEOADD/GEORADIUS 命令演示', 'GeoHash 52-bit 精度编码', 'Haversine 球面距离公式'],
  },
  {
    path: '/skeleton',
    title: '骨架屏 + 图片懒加载',
    icon: <BlockOutlined />,
    color: '#7c3aed',
    bg: '#f5f3ff',
    tagline: 'Skeleton Screen · IntersectionObserver · CLS=0',
    highlights: ['骨架屏 vs 加载圈体验对比', 'IntersectionObserver 懒加载', 'padding-bottom 宽高比防 CLS'],
  },
  {
    path: '/diffview',
    title: 'Diff 对比查看器',
    icon: <DiffOutlined />,
    color: '#dc2626',
    bg: '#fff1f2',
    tagline: 'LCS 算法 · Unified · Side-by-Side',
    highlights: ['LCS DP 行级 diff 算法', 'Unified / Side-by-Side 视图', '上下文折叠，3行 context'],
  },
  {
    path: '/leafletmap',
    title: 'Leaflet 地图可视化',
    icon: <GlobalOutlined />,
    color: '#059669',
    bg: '#f0fdf4',
    tagline: '标记 · 热力图 · 轨迹 · POI 聚合',
    highlights: ['divIcon 自定义 HTML 标记', '轨迹按速度分段着色', 'POI 网格聚合 + 弹窗'],
  },
  {
    path: '/threegeo',
    title: 'Three.js 几何体材质',
    icon: <BoxPlotOutlined />,
    color: '#4f46e5',
    bg: '#f5f3ff',
    tagline: 'PBR 材质 · 灯光系统 · 轨道控制',
    highlights: ['6 种几何体实时切换', 'roughness/metalness PBR 参数', 'OrbitControls 交互旋转'],
  },
  {
    path: '/particlesys',
    title: 'Three.js 粒子系统',
    icon: <StarOutlined />,
    color: '#0891b2',
    bg: '#ecfeff',
    tagline: 'GLSL 着色器 · 8 万粒子 · 鼠标排斥',
    highlights: ['GLSL 顶点着色器驱动波动', 'AdditiveBlending 发光效果', '鼠标世界坐标排斥粒子'],
  },
];

export default function Home() {
  const navigate = useNavigate();
  const { user } = useAuthStore();

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      {/* Hero 区 */}
      <div className="home-hero">
        <h1>你好，{user?.display_name || user?.username} 👋</h1>
        <p>
          本 Demo 涵盖 <b style={{ color: '#fff' }}>33 个</b> 面试常见复杂场景，每个场景均有
          可交互 Demo + 原理讲解 + 错误案例 + 性能基准 + 面试追问。
        </p>
        <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {user?.permissions.map((p) => (
            <Tag key={p} color="purple" style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', fontSize: 11 }}>
              {p}
            </Tag>
          ))}
        </div>
      </div>

      {/* 场景网格 */}
      <div style={{ padding: '28px 32px' }}>
        <Row gutter={[20, 20]}>
          {SCENES.map((s) => {
            const accessible = !s.permission || user?.permissions.includes(s.permission);
            return (
              <Col key={s.path} xs={24} sm={12} xl={8}>
                <div
                  className={`scene-card ${accessible ? '' : 'disabled'}`}
                  style={{
                    background: '#fff',
                    border: '1px solid #e5e7eb',
                    borderRadius: 12,
                    padding: 20,
                    transition: 'transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease',
                    cursor: accessible ? 'pointer' : 'not-allowed',
                    opacity: accessible ? 1 : 0.5,
                  }}
                  onClick={() => accessible && navigate(s.path)}
                  onMouseEnter={(e) => {
                    if (!accessible) return;
                    const el = e.currentTarget;
                    el.style.transform = 'translateY(-4px)';
                    el.style.boxShadow = '0 12px 32px rgba(79, 70, 229, 0.12)';
                    el.style.borderColor = '#a5b4fc';
                  }}
                  onMouseLeave={(e) => {
                    const el = e.currentTarget;
                    el.style.transform = '';
                    el.style.boxShadow = '';
                    el.style.borderColor = '#e5e7eb';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div
                      className="scene-card-icon"
                      style={{ background: s.bg, color: s.color }}
                    >
                      {s.icon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span className="scene-card-title">{s.title}</span>
                        {!accessible
                          ? <Tag color="default" style={{ fontSize: 10, margin: 0 }}>无权限</Tag>
                          : <ArrowRightOutlined style={{ color: '#9ca3af', fontSize: 12 }} />
                        }
                      </div>
                      <div className="scene-card-tagline">{s.tagline}</div>
                    </div>
                  </div>

                  <ul className="scene-card-highlights" style={{ color: s.color }}>
                    {s.highlights.map((h) => (
                      <li key={h} style={{ color: '#4b5563' }}>
                        <span style={{ width: 5, height: 5, borderRadius: '50%', background: s.color, opacity: 0.5, flexShrink: 0, display: 'inline-block' }} />
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
              </Col>
            );
          })}
        </Row>

        <div style={{ marginTop: 32, padding: '16px 20px', background: '#f8fafc', borderRadius: 10, border: '1px solid #e5e7eb' }}>
          <Text type="secondary" style={{ fontSize: 13 }}>
            💡 <b>使用提示</b>：每个场景页有「Demo 演示」「原理讲解」「面试追问」三个 Tab。建议先跑 Demo，再切原理讲解边演示边讲。
          </Text>
        </div>
      </div>
    </div>
  );
}
