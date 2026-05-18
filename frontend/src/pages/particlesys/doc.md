# Three.js 粒子系统

## 1. THREE.Points — 粒子渲染

```ts
const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

const material = new THREE.PointsMaterial({
  size: 0.05,
  color: 0x4f46e5,
  transparent: true,
  sizeAttenuation: true, // 近大远小
});

const particles = new THREE.Points(geometry, material);
scene.add(particles);
```

`THREE.Points` 比 N 个 Mesh 高效得多：GPU 单次 drawCall 渲染所有粒子。

## 2. 自定义 GLSL 着色器

`THREE.ShaderMaterial` 允许完全自定义 GPU 着色逻辑：

```glsl
// 顶点着色器（每个粒子执行一次）
uniform float uTime;
attribute float aRandom;  // 每粒子随机值

void main() {
    vec3 pos = position;
    pos.y += sin(uTime + position.x * 2.0) * 0.15;  // 波动动画
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = 3.0 * (200.0 / -gl_Position.z);  // 透视缩放
}

// 片元着色器（每个像素执行一次）
void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;  // 圆形裁剪
    gl_FragColor = vec4(color, 1.0 - smoothstep(0.3, 0.5, d));
}
```

## 3. 加法混合（AdditiveBlending）

```ts
material.blending = THREE.AdditiveBlending;
material.depthWrite = false;
```

粒子重叠时颜色相加，产生"发光"效果（星光/火焰/魔法）。普通 `NormalBlending` 重叠时后者覆盖前者。

## 4. 鼠标排斥（Raycaster + Uniform）

```glsl
// 顶点着色器中：
uniform vec3 uMouse;
vec3 toMouse = pos - uMouse;
float dist = length(toMouse);
if (dist < 2.5) {
    pos += normalize(toMouse) * (2.5 - dist) * 0.4;
}
```

JS 端每帧更新鼠标世界坐标并传入 uniform：

```ts
raycaster.setFromCamera(mouse2D, camera);
raycaster.ray.intersectPlane(mousePlane, mouseWorld);
material.uniforms.uMouse.value = mouseWorld;
```

## 5. 星系形状生成

```ts
for (let i = 0; i < count; i++) {
    const arm = Math.floor(Math.random() * 3); // 3 臂
    const angle = (arm / 3) * Math.PI * 2 + Math.random() * 1.5;
    const r = Math.random() * 8 + 0.5;
    positions[i3]     = Math.cos(angle + r * 0.5) * r;  // 旋臂弯曲
    positions[i3 + 2] = Math.sin(angle + r * 0.5) * r;
    positions[i3 + 1] = (Math.random() - 0.5) * spread; // 薄厚度
}
```

## 6. 面试追问

**Q: 10 万粒子为什么不卡？**  
A: 所有粒子数据在 GPU Buffer 中，JS 只传 uniform（几个 float），渲染一次 drawCall。相比 10 万个 DOM 元素或 Mesh 对象，节省了大量 CPU 开销。

**Q: 如何实现粒子间的物理碰撞？**  
A: CPU 方案：每帧遍历粒子对（O(N²)，N>1000 开始卡）；GPU 方案：用 GPGPU（双缓冲纹理存储位置/速度，着色器更新），可模拟 100 万粒子。

**Q: 粒子如何贴图（星形/心形等）？**  
A: `PointsMaterial.map = textureLoader.load('star.png')` 设置贴图，结合 `transparent: true` 和透明背景 PNG。
