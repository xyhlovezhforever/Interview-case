import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Alert, Button, Card, Col, Row, Slider, Space, Switch, Tag, Typography,
} from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

const PARTICLE_COUNT = 80_000;

// ─── 粒子系统顶点着色器 ───────────────────────────────────────────────────────

const VERT_SHADER = `
  uniform float uTime;
  uniform float uSize;
  uniform float uSpeed;
  uniform vec3  uMouse;

  attribute float aRandom;

  varying vec3 vColor;

  void main() {
    vec3 pos = position;

    // 每个粒子有独立的漂移速度（基于 aRandom）
    float t = uTime * uSpeed * (0.5 + aRandom * 0.5);
    pos.y += sin(t + position.x * 2.0) * 0.15;
    pos.x += cos(t + position.z * 1.5) * 0.1;

    // 鼠标排斥：靠近鼠标则被推开
    vec3 toMouse = pos - uMouse;
    float dist = length(toMouse);
    if (dist < 2.5) {
      pos += normalize(toMouse) * (2.5 - dist) * 0.4;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // 按深度缩放粒子大小（近大远小）
    gl_PointSize = uSize * (200.0 / -mvPosition.z);

    // 颜色：根据 y 位置渐变（蓝紫 → 粉）
    float norm = (pos.y + 8.0) / 16.0;
    vColor = mix(vec3(0.31, 0.27, 0.9), vec3(0.98, 0.36, 0.73), norm);
  }
`;

const FRAG_SHADER = `
  varying vec3 vColor;

  void main() {
    // 圆形粒子（点精灵默认是方形）
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float alpha = 1.0 - smoothstep(0.3, 0.5, d);
    gl_FragColor = vec4(vColor, alpha * 0.85);
  }
`;

// ─── 生成粒子位置（球形/星系形/方形） ─────────────────────────────────────────

type Shape = 'sphere' | 'galaxy' | 'cube' | 'wave';

function generatePositions(shape: Shape, count: number): Float32Array {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    if (shape === 'sphere') {
      const phi = Math.acos(2 * Math.random() - 1);
      const theta = Math.random() * Math.PI * 2;
      const r = 6 * Math.cbrt(Math.random()); // 立方根使分布均匀
      positions[i3]     = r * Math.sin(phi) * Math.cos(theta);
      positions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i3 + 2] = r * Math.cos(phi);
    } else if (shape === 'galaxy') {
      const arm = Math.floor(Math.random() * 3); // 3 臂星系
      const angle = (arm / 3) * Math.PI * 2 + Math.random() * 1.5;
      const r = Math.random() * 8 + 0.5;
      const spread = 0.4 * (1 - r / 9);
      positions[i3]     = Math.cos(angle + r * 0.5) * r + (Math.random() - 0.5) * spread * 4;
      positions[i3 + 1] = (Math.random() - 0.5) * spread * 3;
      positions[i3 + 2] = Math.sin(angle + r * 0.5) * r + (Math.random() - 0.5) * spread * 4;
    } else if (shape === 'cube') {
      positions[i3]     = (Math.random() - 0.5) * 14;
      positions[i3 + 1] = (Math.random() - 0.5) * 14;
      positions[i3 + 2] = (Math.random() - 0.5) * 14;
    } else { // wave
      const x = (Math.random() - 0.5) * 16;
      const z = (Math.random() - 0.5) * 16;
      const y = Math.sin(x * 0.5) * Math.cos(z * 0.5) * 3;
      positions[i3] = x; positions[i3 + 1] = y; positions[i3 + 2] = z;
    }
  }
  return positions;
}

// ─── 主组件 ───────────────────────────────────────────────────────────────────

function ParticleScene() {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<any>(null);
  const [shape, setShape] = useState<Shape>('galaxy');
  const [particleSize, setParticleSize] = useState(2.5);
  const [speed, setSpeed] = useState(0.5);
  const [mouseRepel, setMouseRepel] = useState(true);
  const [fps, setFps] = useState(0);
  const fpsRef = useRef({ frames: 0, last: Date.now() });

  useEffect(() => {
    if (!mountRef.current) return;
    const W = mountRef.current.clientWidth;
    const H = mountRef.current.clientHeight || 500;

    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mountRef.current.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#000005');

    const camera = new THREE.PerspectiveCamera(60, W / H, 0.1, 100);
    camera.position.set(0, 4, 18);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.04;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.3;

    // 粒子几何体
    const geo = new THREE.BufferGeometry();
    const positions = generatePositions(shape, PARTICLE_COUNT);
    const randoms = new Float32Array(PARTICLE_COUNT);
    for (let i = 0; i < PARTICLE_COUNT; i++) randoms[i] = Math.random();

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 1));

    // Shader 材质
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT_SHADER,
      fragmentShader: FRAG_SHADER,
      uniforms: {
        uTime:  { value: 0 },
        uSize:  { value: particleSize },
        uSpeed: { value: speed },
        uMouse: { value: new THREE.Vector3(9999, 9999, 9999) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending, // 叠加混合，粒子重叠时更亮
    });

    const points = new THREE.Points(geo, mat);
    scene.add(points);

    // 鼠标射线投影
    const raycaster = new THREE.Raycaster();
    const mouse2D = new THREE.Vector2();
    const mousePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1));
    const mouseWorld = new THREE.Vector3();

    const onMouseMove = (e: MouseEvent) => {
      if (!mountRef.current) return;
      const rect = mountRef.current.getBoundingClientRect();
      mouse2D.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse2D.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };
    renderer.domElement.addEventListener('mousemove', onMouseMove);

    const clock = new THREE.Clock();
    let animId = 0;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uSize.value = particleSize;
      mat.uniforms.uSpeed.value = speed;

      // 更新鼠标世界坐标
      if (mouseRepel) {
        raycaster.setFromCamera(mouse2D, camera);
        raycaster.ray.intersectPlane(mousePlane, mouseWorld);
        mat.uniforms.uMouse.value = mouseWorld;
      } else {
        mat.uniforms.uMouse.value.set(9999, 9999, 9999);
      }

      controls.update();
      renderer.render(scene, camera);

      fpsRef.current.frames++;
      const now = Date.now();
      if (now - fpsRef.current.last > 1000) {
        setFps(fpsRef.current.frames);
        fpsRef.current = { frames: 0, last: now };
      }
    };
    animate();

    sceneRef.current = { renderer, scene, camera, controls, geo, mat, points, animId };

    const onResize = () => {
      if (!mountRef.current) return;
      const W2 = mountRef.current.clientWidth;
      const H2 = mountRef.current.clientHeight || 500;
      camera.aspect = W2 / H2;
      camera.updateProjectionMatrix();
      renderer.setSize(W2, H2);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      renderer.domElement.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', onResize);
      geo.dispose(); mat.dispose(); renderer.dispose();
      mountRef.current?.removeChild(renderer.domElement);
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]); // shape 改变时重建几何体

  // 实时更新 uniform（不重建场景）
  useEffect(() => {
    if (sceneRef.current?.mat) sceneRef.current.mat.uniforms.uSize.value = particleSize;
  }, [particleSize]);
  useEffect(() => {
    if (sceneRef.current?.mat) sceneRef.current.mat.uniforms.uSpeed.value = speed;
  }, [speed]);

  const shapeOptions = [
    { value: 'galaxy', label: '🌌 星系（3 臂旋涡）' },
    { value: 'sphere', label: '🔵 球形分布' },
    { value: 'cube',   label: '🎲 随机方形' },
    { value: 'wave',   label: '🌊 正弦波面' },
  ] as const;

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon
        message={`${(PARTICLE_COUNT / 1000).toFixed(0)}K 粒子 · GLSL 着色器驱动 · 加法混合 · 鼠标排斥`}
        description="鼠标移到粒子上，粒子会被推开。拖拽旋转观察不同角度。"
      />

      <Row gutter={[16, 0]}>
        {/* 控制面板 */}
        <Col xs={24} lg={6}>
          <Card size="small" title="粒子形状" style={{ marginBottom: 12 }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              {shapeOptions.map(opt => (
                <Button key={opt.value} type={shape === opt.value ? 'primary' : 'default'}
                  block size="small" onClick={() => setShape(opt.value as Shape)}>
                  {opt.label}
                </Button>
              ))}
            </Space>
          </Card>

          <Card size="small" title="参数调节" style={{ marginBottom: 12 }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <div>
                <Text style={{ fontSize: 12 }}>粒子大小：{particleSize.toFixed(1)}</Text>
                <Slider min={0.5} max={6} step={0.1} value={particleSize} onChange={setParticleSize} />
              </div>
              <div>
                <Text style={{ fontSize: 12 }}>动画速度：{speed.toFixed(1)}</Text>
                <Slider min={0} max={3} step={0.1} value={speed} onChange={setSpeed} />
              </div>
              <Space>
                <Switch checked={mouseRepel} onChange={setMouseRepel} size="small" />
                <Text style={{ fontSize: 12 }}>鼠标排斥</Text>
              </Space>
            </Space>
          </Card>

          <Card size="small" title="技术数据">
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <Text type="secondary">粒子数</Text>
                <Text strong>{PARTICLE_COUNT.toLocaleString()}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <Text type="secondary">FPS</Text>
                <Text strong style={{ color: fps > 50 ? '#10b981' : fps > 30 ? '#f59e0b' : '#ef4444' }}>{fps}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <Text type="secondary">渲染方式</Text>
                <Tag style={{ fontSize: 10 }}>THREE.Points</Tag>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <Text type="secondary">着色器</Text>
                <Tag color="purple" style={{ fontSize: 10 }}>GLSL</Tag>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <Text type="secondary">混合模式</Text>
                <Tag color="blue" style={{ fontSize: 10 }}>Additive</Tag>
              </div>
            </Space>
          </Card>
        </Col>

        {/* WebGL 画布 */}
        <Col xs={24} lg={18}>
          <div
            ref={mountRef}
            style={{
              width: '100%', height: 520,
              borderRadius: 10,
              border: '1px solid #1a1a2e',
              overflow: 'hidden',
              background: '#000005',
              cursor: 'grab',
            }}
          />
        </Col>
      </Row>
    </Space>
  );
}

export default function ParticleSysPage() {
  return (
    <SceneShell title="Three.js 粒子系统" icon="✨" demo={<ParticleScene />} doc={doc} steps={steps} />
  );
}
