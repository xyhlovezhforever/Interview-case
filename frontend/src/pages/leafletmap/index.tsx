import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Button, Card, Col, Row, Select, Space, Statistic, Tag, Typography, message,
} from 'antd';
import {
  AimOutlined, CarOutlined, EnvironmentOutlined, FireOutlined, TeamOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

// Leaflet 默认图标路径修复
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const { Text } = Typography;

type MapMode = 'markers' | 'heatmap' | 'track' | 'clusters';

// ─── 颜色工具 ─────────────────────────────────────────────────────────────────

function speedColor(speed: number): string {
  if (speed < 30) return '#10b981';
  if (speed < 60) return '#f59e0b';
  return '#ef4444';
}

function heatColor(intensity: number): string {
  const r = Math.round(255 * intensity);
  const g = Math.round(255 * (1 - intensity) * 0.5);
  return `rgba(${r},${g},0,${0.4 + intensity * 0.5})`;
}

// ─── 弹窗 HTML ─────────────────────────────────────────────────────────────────

function cityPopup(city: any) {
  return `
    <div style="font-size:13px;line-height:1.8">
      <b style="font-size:15px">${city.name}</b>
      <br/>类型：<span style="color:#4f46e5">${city.type}</span>
      <br/>人口：<b>${city.pop}</b> 万
      <br/>坐标：${city.lat}, ${city.lng}
    </div>`;
}

// ─── Demo 组件 ────────────────────────────────────────────────────────────────

function Demo() {
  const mapRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.Layer[]>([]);
  const [mode, setMode] = useState<MapMode>('markers');
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<Record<string, any>>({});

  // 初始化地图（只运行一次）
  useEffect(() => {
    if (!mapRef.current || leafletRef.current) return;
    const map = L.map(mapRef.current, {
      center: [35, 110],
      zoom: 4,
      zoomControl: true,
    });
    // 使用 OpenStreetMap 瓦片（免费，无需 API key）
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 18,
    }).addTo(map);
    leafletRef.current = map;
    return () => {
      map.remove();
      leafletRef.current = null;
    };
  }, []);

  // 清除所有图层
  const clearLayers = useCallback(() => {
    layersRef.current.forEach(l => l.remove());
    layersRef.current = [];
  }, []);

  // 各模式加载数据并渲染图层
  const loadMode = useCallback(async (m: MapMode) => {
    const map = leafletRef.current;
    if (!map) return;
    clearLayers();
    setLoading(true);

    try {
      if (m === 'markers') {
        const { data } = await client.get('/leafletmap/markers');
        setStats({ total: data.total, desc: '城市标记点，点击查看详情' });
        const markers: L.Layer[] = data.markers.map((city: any) => {
          const size = Math.max(10, Math.min(30, city.pop / 100));
          const icon = L.divIcon({
            html: `<div style="
              width:${size}px;height:${size}px;border-radius:50%;
              background:rgba(79,70,229,0.75);border:2px solid #fff;
              display:flex;align-items:center;justify-content:center;
              color:#fff;font-size:${Math.max(8, size / 3)}px;font-weight:700;
              box-shadow:0 2px 6px rgba(0,0,0,0.3)
            ">${city.name[0]}</div>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2],
            className: '',
          });
          const m = L.marker([city.lat, city.lng], { icon })
            .bindPopup(cityPopup(city), { maxWidth: 200 });
          return m;
        });
        const group = L.layerGroup(markers).addTo(map);
        layersRef.current.push(group);
        map.setView([35, 110], 4);
      }

      if (m === 'heatmap') {
        const { data } = await client.get('/leafletmap/heatmap');
        setStats({ total: data.total, desc: '热力图：模拟人口/活跃度密度' });
        const circles: L.Layer[] = data.points.map((p: any) =>
          L.circleMarker([p.lat, p.lng], {
            radius: 8 * p.intensity + 2,
            fillColor: heatColor(p.intensity),
            fillOpacity: p.intensity * 0.7 + 0.1,
            stroke: false,
          })
        );
        const group = L.layerGroup(circles).addTo(map);
        layersRef.current.push(group);
        map.setView([32, 113], 5);
      }

      if (m === 'track') {
        const { data } = await client.get('/leafletmap/track');
        setStats({
          total: data.total_points,
          desc: `轨迹 ${data.total_points} 个点，行驶 ${Math.round(data.duration_seconds / 60)} 分钟`,
        });
        const track: [number, number][] = data.track.map((p: any) => [p.lat, p.lng]);
        // 起点/终点标记
        const startIcon = L.divIcon({
          html: '<div style="background:#10b981;color:#fff;padding:2px 6px;border-radius:4px;font-size:11px;white-space:nowrap">起点</div>',
          className: '', iconAnchor: [20, 10],
        });
        const endIcon = L.divIcon({
          html: '<div style="background:#ef4444;color:#fff;padding:2px 6px;border-radius:4px;font-size:11px;white-space:nowrap">终点</div>',
          className: '', iconAnchor: [20, 10],
        });
        // 分段着色（按速度）
        for (let i = 0; i < data.track.length - 1; i++) {
          const p1 = data.track[i], p2 = data.track[i + 1];
          const seg = L.polyline([[p1.lat, p1.lng], [p2.lat, p2.lng]], {
            color: speedColor(p2.speed),
            weight: 4,
            opacity: 0.85,
          }).bindTooltip(`速度：${p2.speed} km/h`, { sticky: true });
          layersRef.current.push(seg.addTo(map));
        }
        layersRef.current.push(
          L.marker(track[0], { icon: startIcon }).addTo(map),
          L.marker(track[track.length - 1], { icon: endIcon }).addTo(map),
        );
        map.fitBounds(L.latLngBounds(track), { padding: [40, 40] });
      }

      if (m === 'clusters') {
        const { data } = await client.get('/leafletmap/clusters');
        setStats({ total: data.total, desc: 'POI 聚合：缩放地图观察聚合/展开效果' });
        // 简单聚合：按格子分组，用数字气泡显示
        const CELL = 0.5; // 度
        const grid: Record<string, any[]> = {};
        data.pois.forEach((poi: any) => {
          const key = `${Math.floor(poi.lat / CELL)},${Math.floor(poi.lng / CELL)}`;
          if (!grid[key]) grid[key] = [];
          grid[key].push(poi);
        });
        const zoom = map.getZoom();
        // 低缩放显示聚合数字，高缩放显示单个点
        const clusterMarkers: L.Layer[] = Object.entries(grid).map(([, pois]) => {
          const clat = pois.reduce((s, p) => s + p.lat, 0) / pois.length;
          const clng = pois.reduce((s, p) => s + p.lng, 0) / pois.length;
          const icon = L.divIcon({
            html: `<div style="
              background:rgba(220,38,38,0.85);color:#fff;
              width:36px;height:36px;border-radius:50%;
              display:flex;align-items:center;justify-content:center;
              font-weight:700;font-size:13px;border:2px solid #fff;
              box-shadow:0 2px 8px rgba(0,0,0,0.3)
            ">${pois.length}</div>`,
            iconSize: [36, 36], iconAnchor: [18, 18], className: '',
          });
          return L.marker([clat, clng], { icon })
            .bindPopup(`<b>该区域 ${pois.length} 个 POI</b><br/>` +
              pois.slice(0, 3).map((p: any) => `${p.name}（${p.category}）★${p.rating}`).join('<br/>') +
              (pois.length > 3 ? `<br/>...等 ${pois.length} 处` : ''));
        });
        const group = L.layerGroup(clusterMarkers).addTo(map);
        layersRef.current.push(group);
        map.setView([35, 113], 4);
      }
    } catch (e) {
      message.error('数据加载失败');
    } finally {
      setLoading(false);
    }
  }, [clearLayers]);

  useEffect(() => {
    loadMode(mode);
  }, [mode, loadMode]);

  const modeOptions = [
    { value: 'markers', label: '城市标记', icon: <EnvironmentOutlined />, color: '#4f46e5' },
    { value: 'heatmap', label: '热力图', icon: <FireOutlined />, color: '#ef4444' },
    { value: 'track', label: '行驶轨迹', icon: <CarOutlined />, color: '#10b981' },
    { value: 'clusters', label: 'POI 聚合', icon: <TeamOutlined />, color: '#dc2626' },
  ] as const;

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon
        message="Leaflet 地图演示（OpenStreetMap 瓦片，无需 API Key）"
        description="切换模式体验地图不同用法：城市标记/热力图/轨迹/聚合"
      />

      {/* 控制栏 */}
      <Card size="small">
        <Row gutter={16} align="middle">
          <Col flex={1}>
            <Space wrap>
              {modeOptions.map(opt => (
                <Button
                  key={opt.value}
                  type={mode === opt.value ? 'primary' : 'default'}
                  icon={opt.icon}
                  onClick={() => setMode(opt.value as MapMode)}
                  loading={loading && mode === opt.value}
                  style={mode === opt.value ? { background: opt.color, borderColor: opt.color } : {}}
                >
                  {opt.label}
                </Button>
              ))}
            </Space>
          </Col>
          {stats.total && (
            <Col>
              <Tag color="blue">{stats.total} 个数据点</Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>{stats.desc}</Text>
            </Col>
          )}
        </Row>
      </Card>

      {/* 地图容器 */}
      <div
        ref={mapRef}
        style={{
          height: 520,
          borderRadius: 10,
          border: '1px solid #e5e7eb',
          overflow: 'hidden',
        }}
      />

      {/* 当前模式说明 */}
      <Card size="small" title="技术实现说明">
        <Row gutter={16}>
          {mode === 'markers' && [
            ['L.marker / L.divIcon', '自定义 HTML 图标，大小与人口成正比'],
            ['bindPopup', '点击弹出信息框，支持 HTML 内容'],
            ['L.layerGroup', '批量管理图层，支持整组添加/移除'],
            ['setView / fitBounds', '编程式控制地图视角和缩放级别'],
          ].map(([k, v]) => (
            <Col span={12} key={k} style={{ marginBottom: 6 }}>
              <Tag style={{ marginBottom: 2, fontSize: 11 }}>{k}</Tag>
              <br /><Text type="secondary" style={{ fontSize: 12 }}>{v}</Text>
            </Col>
          ))}
          {mode === 'heatmap' && [
            ['L.circleMarker', '圆形标记，半径/颜色/透明度编码数值大小'],
            ['热力渲染', '强度 → RGB 渐变色（绿-黄-红）'],
            ['数据生成', '高斯分布模拟密度聚集，接近真实热力分布'],
            ['生产替代', 'leaflet.heat 插件，WebGL 渲染百万点'],
          ].map(([k, v]) => (
            <Col span={12} key={k} style={{ marginBottom: 6 }}>
              <Tag style={{ marginBottom: 2, fontSize: 11 }}>{k}</Tag>
              <br /><Text type="secondary" style={{ fontSize: 12 }}>{v}</Text>
            </Col>
          ))}
          {mode === 'track' && [
            ['L.polyline', '折线连接轨迹点'],
            ['分段着色', '每段按速度着色（绿<30 / 黄30-60 / 红>60 km/h）'],
            ['bindTooltip sticky', '鼠标悬停显示速度信息'],
            ['fitBounds', '自动调整视野包含整条轨迹'],
          ].map(([k, v]) => (
            <Col span={12} key={k} style={{ marginBottom: 6 }}>
              <Tag style={{ marginBottom: 2, fontSize: 11 }}>{k}</Tag>
              <br /><Text type="secondary" style={{ fontSize: 12 }}>{v}</Text>
            </Col>
          ))}
          {mode === 'clusters' && [
            ['网格聚合', '按经纬度网格分组，组内 POI 用数字气泡表示'],
            ['bindPopup', '点击聚合点查看前几条 POI 预览'],
            ['生产方案', 'Leaflet.markercluster 插件，动态缩放聚合/展开'],
            ['超大数据', '10 万点用 canvas 渲染：L.canvas()'],
          ].map(([k, v]) => (
            <Col span={12} key={k} style={{ marginBottom: 6 }}>
              <Tag style={{ marginBottom: 2, fontSize: 11 }}>{k}</Tag>
              <br /><Text type="secondary" style={{ fontSize: 12 }}>{v}</Text>
            </Col>
          ))}
        </Row>
      </Card>
    </Space>
  );
}

export default function LeafletMapPage() {
  return (
    <SceneShell title="Leaflet 地图可视化" icon="🗺️" demo={<Demo />} doc={doc} steps={steps} />
  );
}
