# Three.js 几何体 — 手动测试步骤

## 1. 几何体切换

1. 左侧下拉选「扭结（TorusKnotGeometry）」，观察顶点数和面数
2. 切换到「球体」，注意面数远少于扭结
3. 切换到「十二面体」，观察规则多面体的低面数
4. 每次切换，右上角 FPS 和顶点统计实时更新

## 2. 材质对比

1. 选「MeshStandardMaterial（PBR）」，拖动粗糙度从 0→100%
2. roughness=0：高反光镜面效果
3. roughness=100：完全漫反射，无高光
4. metalness=100 + roughness=20：金属质感
5. 切换「MeshNormalMaterial（法线）」：每个面颜色代表法线方向

## 3. 灯光控制

1. 点击「点光颜色」色块，改为红色
2. 观察物体侧面被红色点光照亮
3. 改为蓝色，再改回白色

## 4. 自动旋转 / 网格

1. 关闭「自动旋转」，手动拖拽观察任意角度
2. 关闭「显示网格」，场景更干净
3. 开启「自动旋转」，物体缓慢旋转

## 面试演示要点

- PBR 材质：展示 roughness/metalness 的物理意义
- 顶点数：解释为什么 sphere(64,64) 有 4225 个顶点
- 灯光组合：AmbientLight + DirectionalLight + PointLight 三种灯光叠加
- 轨道控制：OrbitControls 的 enableDamping 惯性效果
