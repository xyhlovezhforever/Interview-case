# Leaflet 地图可视化

## 1. 为什么选 Leaflet

| 库 | 大小 | API Key | 3D | 适用场景 |
|---|---|---|---|---|
| **Leaflet** | 42KB | 不需要 | ❌ | 2D 地图，轻量，开源 |
| Mapbox GL JS | 2.8MB | 需要 | ✅ | 3D/向量瓦片，高性能 |
| 高德 JS API | ~500KB | 需要 | 部分 | 国内地图，数据准确 |
| ArcGIS JS SDK | 10MB+ | 需要 | ✅ | GIS 专业场景 |

Leaflet 是面试展示的最佳选择：轻量、无需 API key、文档清晰。

## 2. 核心概念

```
Map（地图容器）
  ├── TileLayer（瓦片图层：OSM/高德/卫星）
  ├── Marker（标记点）
  ├── Polyline / Polygon（线/面）
  ├── Circle / CircleMarker（圆形）
  ├── GeoJSON（地理要素集合）
  ├── LayerGroup（图层组）
  └── Popup / Tooltip（弹窗/提示）
```

## 3. 初始化

```tsx
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

const map = L.map('map-container', {
  center: [39.9, 116.4],  // [lat, lng]
  zoom: 10,
});

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '© OpenStreetMap contributors',
}).addTo(map);
```

React 中注意：在 `useEffect` 里初始化，并在 cleanup 里调用 `map.remove()`，防止重复挂载。

## 4. 热力图实现

Leaflet 原生没有热力图，生产用 **leaflet.heat** 插件：

```js
import 'leaflet.heat';
const heat = L.heatLayer(points, {
  radius: 25,
  blur: 15,
  maxZoom: 17,
}).addTo(map);
```

本演示用 `circleMarker` 模拟（教学用），通过颜色和大小编码强度值。

## 5. 轨迹可视化

```js
// 按速度分段着色
for (let i = 0; i < track.length - 1; i++) {
  L.polyline([track[i], track[i+1]], {
    color: speedToColor(track[i+1].speed),
    weight: 4,
  }).bindTooltip(`${track[i+1].speed} km/h`, { sticky: true })
    .addTo(map);
}
```

## 6. 面试追问

**Q: Leaflet 如何渲染 10 万个标记点？**  
A: 默认 DOM 渲染，10 万 marker 会卡死。解决：1. `L.canvas()` Canvas 渲染；2. Leaflet.markercluster 聚合；3. leaflet-virtualized 虚拟化。

**Q: 瓦片地图的层级（zoom）代表什么？**  
A: zoom=0 全球 1 张 256×256 瓦片；zoom=n 有 4^n 张瓦片。zoom=18 时每像素约 0.6m（城市街道级）。

**Q: 如何在地图上画圆形围栏（GeoFence）？**  
A: `L.circle([lat, lng], { radius: 1000 })` 画米为单位的圆；复杂多边形用 `L.polygon(coords)`；监听用户进出围栏用 `turf.booleanPointInPolygon()`。
