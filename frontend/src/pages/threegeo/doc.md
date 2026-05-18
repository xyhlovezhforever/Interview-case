# Three.js 几何体与材质

## 1. Three.js 核心三要素

```
Scene（场景）— 所有对象的容器
Camera（相机）— 观察视角（透视/正交）
Renderer（渲染器）— 将场景绘制到 Canvas
```

渲染循环：

```ts
function animate() {
  requestAnimationFrame(animate);
  mesh.rotation.y += 0.01;
  renderer.render(scene, camera);
}
animate();
```

## 2. 几何体（Geometry）

Three.js 内置几何体均继承自 `BufferGeometry`，数据存储在 GPU Buffer：

```ts
// 顶点属性
geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
```

常用几何体：
- `BoxGeometry(w, h, d, segX, segY, segZ)` — 细分段数影响顶点数
- `SphereGeometry(r, widthSegs, heightSegs)` — 64 段 = 球形流畅
- `TorusKnotGeometry(r, tube, tubeSeg, radSeg)` — 复杂拓扑

## 3. PBR 材质（MeshStandardMaterial）

基于物理的渲染（Physically Based Rendering）：

```ts
const mat = new THREE.MeshStandardMaterial({
  color: 0x4f46e5,
  roughness: 0.3,   // 0=完全光滑镜面，1=完全粗糙
  metalness: 0.8,   // 0=非金属，1=金属
  envMap: envTexture, // 环境贴图（反射）
});
```

**roughness**：控制漫反射/镜面反射比例  
**metalness**：控制金属质感（金属=反射环境色，非金属=反射高光）

## 4. 灯光

```ts
// 环境光：均匀照亮所有面，无阴影
new THREE.AmbientLight(0xffffff, 0.4)

// 平行光：模拟太阳，可产生阴影
const dir = new THREE.DirectionalLight(0xffffff, 1.5);
dir.castShadow = true;

// 点光源：向四周发射，衰减
new THREE.PointLight(0x4f46e5, 2, 15);

// 聚光灯：锥形，可投影
new THREE.SpotLight(0xffffff, 1, 20, Math.PI / 6);
```

## 5. 轨道控制（OrbitControls）

```ts
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;  // 惯性阻尼
controls.dampingFactor = 0.05;
controls.autoRotate = true;
controls.autoRotateSpeed = 1.5;

// 必须在 animate 循环里调用
function animate() {
  controls.update(); // 更新阻尼
  renderer.render(scene, camera);
}
```

## 6. 面试追问

**Q: 如何优化 Three.js 性能？**  
A: 1. 减少 drawCall（合并几何体 BufferGeometryUtils.mergeGeometries）；2. LOD（远处用低多边形）；3. 实例化渲染（InstancedMesh）；4. 纹理压缩（KTX2/Basis）；5. 视锥剔除（frustumCulled）。

**Q: 如何实现物体拾取（点击检测）？**  
A: `THREE.Raycaster` 从相机发射射线，调用 `raycaster.intersectObjects(objects)` 返回相交列表。

**Q: Three.js 和 WebGL 的关系？**  
A: Three.js 是 WebGL 的封装库，隐藏了着色器编写、缓冲区管理等底层细节。性能极致场景可直接写 WebGL，但 Three.js 通常已足够。
