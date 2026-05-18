import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Alert, Button, Card, Col, Row, Select, Slider, Space, Switch, Tag, Typography,
} from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

type GeometryType = 'box' | 'sphere' | 'torus' | 'cone' | 'dodecahedron' | 'torusknot';
type MaterialType = 'standard' | 'phong' | 'normal' | 'wireframe' | 'matcap';

// ─── 几何体配置 ────────────────────────────────────────────────────────────────

function createGeometry(type: GeometryType): THREE.BufferGeometry {
  switch (type) {
    case 'box':           return new THREE.BoxGeometry(2, 2, 2, 4, 4, 4);
    case 'sphere':        return new THREE.SphereGeometry(1.2, 64, 64);
    case 'torus':         return new THREE.TorusGeometry(1, 0.4, 32, 100);
    case 'cone':          return new THREE.ConeGeometry(1.2, 2.5, 64);
    case 'dodecahedron':  return new THREE.DodecahedronGeometry(1.3);
    case 'torusknot':     return new THREE.TorusKnotGeometry(0.9, 0.3, 200, 16);
    default:              return new THREE.BoxGeometry(2, 2, 2);
  }
}

function createMaterial(type: MaterialType, color: string): THREE.Material {
  switch (type) {
    case 'standard':
      return new THREE.MeshStandardMaterial({
        color, roughness: 0.3, metalness: 0.6,
      });
    case 'phong':
      return new THREE.MeshPhongMaterial({
        color, shininess: 100, specular: 0xffffff,
      });
    case 'normal':
      return new THREE.MeshNormalMaterial({ flatShading: false });
    case 'wireframe':
      return new THREE.MeshBasicMaterial({ color, wireframe: true });
    case 'matcap':
      return new THREE.MeshNormalMaterial({ flatShading: true });
    default:
      return new THREE.MeshStandardMaterial({ color });
  }
}

// ─── 主 Demo ─────────────────────────────────────────────────────────────────

function ThreeScene() {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    mesh: THREE.Mesh;
    ambientLight: THREE.AmbientLight;
    pointLight: THREE.PointLight;
    dirLight: THREE.DirectionalLight;
    animId: number;
    clock: THREE.Clock;
  } | null>(null);

  const [geoType, setGeoType] = useState<GeometryType>('torusknot');
  const [matType, setMatType] = useState<MaterialType>('standard');
  const [color, setColor] = useState('#4f46e5');
  const [autoRotate, setAutoRotate] = useState(true);
  const [lightColor, setLightColor] = useState('#ffffff');
  const [roughness, setRoughness] = useState(30);
  const [metalness, setMetalness] = useState(60);
  const [envGrid, setEnvGrid] = useState(true);
  const [stats, setStats] = useState({ vertices: 0, faces: 0, fps: 0 });
  const fpsCountRef = useRef({ frames: 0, last: Date.now() });

  // 初始化 Three.js 场景
  useEffect(() => {
    if (!mountRef.current) return;

    const W = mountRef.current.clientWidth;
    const H = mountRef.current.clientHeight || 460;

    // 渲染器
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    mountRef.current.appendChild(renderer.domElement);

    // 场景 + 背景
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a');
    scene.fog = new THREE.Fog('#0f172a', 15, 30);

    // 相机
    const camera = new THREE.PerspectiveCamera(60, W / H, 0.1, 100);
    camera.position.set(0, 2, 6);

    // 轨道控制
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 2;
    controls.maxDistance = 20;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.5;

    // 灯光
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
    dirLight.position.set(5, 8, 5);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    scene.add(dirLight);

    const pointLight = new THREE.PointLight(0x4f46e5, 2, 15);
    pointLight.position.set(-4, 3, -2);
    scene.add(pointLight);

    // 辅助：点光源可视化
    const plHelper = new THREE.PointLightHelper(pointLight, 0.3);
    scene.add(plHelper);

    // 地面格子
    const grid = new THREE.GridHelper(20, 20, 0x334155, 0x1e293b);
    grid.position.y = -1.8;
    scene.add(grid);

    // 初始几何体
    const geo = createGeometry('torusknot');
    const mat = createMaterial('standard', '#4f46e5');
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    scene.add(mesh);

    // 地面接影
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 20),
      new THREE.ShadowMaterial({ opacity: 0.3 }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = -1.8;
    plane.receiveShadow = true;
    scene.add(plane);

    const clock = new THREE.Clock();

    // 更新顶点/面数统计
    const attr = geo.getAttribute('position');
    const idxCount = geo.index ? geo.index.count : attr.count;
    setStats({ vertices: attr.count, faces: Math.round(idxCount / 3), fps: 0 });

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      // 浮动动画
      mesh.position.y = Math.sin(elapsed * 0.8) * 0.15;
      controls.update();
      renderer.render(scene, camera);

      // FPS 统计
      fpsCountRef.current.frames++;
      const now = Date.now();
      if (now - fpsCountRef.current.last > 1000) {
        setStats(s => ({ ...s, fps: fpsCountRef.current.frames }));
        fpsCountRef.current = { frames: 0, last: now };
      }
    };
    animate();

    sceneRef.current = { renderer, scene, camera, controls, mesh, ambientLight, pointLight, dirLight, animId, clock };

    // 响应式
    const onResize = () => {
      if (!mountRef.current) return;
      const W2 = mountRef.current.clientWidth;
      const H2 = mountRef.current.clientHeight || 460;
      camera.aspect = W2 / H2;
      camera.updateProjectionMatrix();
      renderer.setSize(W2, H2);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
      mountRef.current?.removeChild(renderer.domElement);
      sceneRef.current = null;
    };
  }, []);

  // 更新几何体
  useEffect(() => {
    const ref = sceneRef.current;
    if (!ref) return;
    ref.mesh.geometry.dispose();
    ref.mesh.geometry = createGeometry(geoType);
    const attr = ref.mesh.geometry.getAttribute('position');
    const idxCount = ref.mesh.geometry.index ? ref.mesh.geometry.index.count : attr.count;
    setStats(s => ({ ...s, vertices: attr.count, faces: Math.round(idxCount / 3) }));
  }, [geoType]);

  // 更新材质
  useEffect(() => {
    const ref = sceneRef.current;
    if (!ref) return;
    (ref.mesh.material as THREE.Material).dispose();
    const mat = createMaterial(matType, color) as any;
    if (mat.roughness !== undefined) mat.roughness = roughness / 100;
    if (mat.metalness !== undefined) mat.metalness = metalness / 100;
    ref.mesh.material = mat;
  }, [matType, color, roughness, metalness]);

  // 自动旋转
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.controls.autoRotate = autoRotate;
  }, [autoRotate]);

  // 灯光颜色
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.pointLight.color.set(lightColor);
  }, [lightColor]);

  // 网格
  useEffect(() => {
    const ref = sceneRef.current;
    if (!ref) return;
    ref.scene.children
      .filter(c => c instanceof THREE.GridHelper)
      .forEach(g => { (g as THREE.GridHelper).visible = envGrid; });
  }, [envGrid]);

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="鼠标拖拽旋转 · 滚轮缩放 · 右键平移 · 左侧面板调整材质参数" />

      <Row gutter={[16, 0]}>
        {/* 控制面板 */}
        <Col xs={24} lg={7}>
          <Card size="small" title="几何体" style={{ marginBottom: 12 }}>
            <Select value={geoType} onChange={setGeoType} style={{ width: '100%' }}
              options={[
                { value: 'box',          label: '立方体（BoxGeometry）' },
                { value: 'sphere',       label: '球体（SphereGeometry）' },
                { value: 'torus',        label: '圆环（TorusGeometry）' },
                { value: 'cone',         label: '锥体（ConeGeometry）' },
                { value: 'dodecahedron', label: '十二面体' },
                { value: 'torusknot',    label: '扭结（TorusKnotGeometry）' },
              ]}
            />
          </Card>

          <Card size="small" title="材质" style={{ marginBottom: 12 }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <Select value={matType} onChange={setMatType} style={{ width: '100%' }}
                options={[
                  { value: 'standard',  label: 'MeshStandardMaterial（PBR）' },
                  { value: 'phong',     label: 'MeshPhongMaterial（Phong）' },
                  { value: 'normal',    label: 'MeshNormalMaterial（法线）' },
                  { value: 'wireframe', label: 'Wireframe（线框）' },
                  { value: 'matcap',    label: 'FlatShading（平面）' },
                ]}
              />
              <Space>
                <Text style={{ fontSize: 12 }}>颜色：</Text>
                <input type="color" value={color} onChange={e => setColor(e.target.value)}
                  style={{ width: 48, height: 28, border: 'none', padding: 0, cursor: 'pointer' }} />
              </Space>
              {(matType === 'standard') && (
                <>
                  <div>
                    <Text style={{ fontSize: 12 }}>粗糙度（Roughness）: {roughness}%</Text>
                    <Slider value={roughness} onChange={setRoughness} min={0} max={100} />
                  </div>
                  <div>
                    <Text style={{ fontSize: 12 }}>金属度（Metalness）: {metalness}%</Text>
                    <Slider value={metalness} onChange={setMetalness} min={0} max={100} />
                  </div>
                </>
              )}
            </Space>
          </Card>

          <Card size="small" title="灯光 / 场景" style={{ marginBottom: 12 }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <Space>
                <Text style={{ fontSize: 12 }}>点光颜色：</Text>
                <input type="color" value={lightColor} onChange={e => setLightColor(e.target.value)}
                  style={{ width: 48, height: 28, border: 'none', padding: 0 }} />
              </Space>
              <Space>
                <Switch checked={autoRotate} onChange={setAutoRotate} size="small" />
                <Text style={{ fontSize: 12 }}>自动旋转</Text>
              </Space>
              <Space>
                <Switch checked={envGrid} onChange={setEnvGrid} size="small" />
                <Text style={{ fontSize: 12 }}>显示网格</Text>
              </Space>
            </Space>
          </Card>

          {/* 统计 */}
          <Card size="small" title="渲染统计">
            <Row gutter={8}>
              {[
                { label: '顶点数', value: stats.vertices.toLocaleString() },
                { label: '面数', value: stats.faces.toLocaleString() },
                { label: 'FPS', value: stats.fps },
              ].map(({ label, value }) => (
                <Col span={8} key={label} style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 18, fontWeight: 700, color: '#4f46e5' }}>{value}</div>
                  <div style={{ fontSize: 11, color: '#6b7280' }}>{label}</div>
                </Col>
              ))}
            </Row>
          </Card>
        </Col>

        {/* Three.js 画布 */}
        <Col xs={24} lg={17}>
          <div
            ref={mountRef}
            style={{
              width: '100%', height: 520,
              borderRadius: 10,
              border: '1px solid #1e293b',
              overflow: 'hidden',
              background: '#0f172a',
              cursor: 'grab',
            }}
          />
        </Col>
      </Row>
    </Space>
  );
}

function Demo() {
  return <ThreeScene />;
}

export default function ThreeGeoPage() {
  return (
    <SceneShell title="Three.js 几何体与材质" icon="🧊" demo={<Demo />} doc={doc} steps={steps} />
  );
}
