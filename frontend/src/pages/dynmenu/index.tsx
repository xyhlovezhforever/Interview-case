import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Badge, Card, Col, Row, Space, Spin, Tag, Tree, Typography, message,
} from 'antd';
import type { DataNode } from 'antd/es/tree';
import {
  AppstoreOutlined, BarChartOutlined, HomeOutlined,
  LockOutlined, MenuOutlined, ReloadOutlined, SettingOutlined, UnlockOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import { useAuthStore } from '@/store/auth';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface MenuItem {
  id: number;
  parent_id: number;
  name: string;
  path: string | null;
  icon: string;
  type: 'menu' | 'button';
  permission: string | null;
  order: number;
  children?: MenuItem[];
}

interface MenuResponse {
  menus: MenuItem[];
  button_permissions: string[];
  role: string[];
  total_visible: number;
  total_buttons: number;
}

interface AllPermsResponse {
  all_roles: string[];
  role_permissions: Record<string, string[]>;
}

const ICON_MAP: Record<string, React.ReactNode> = {
  HomeOutlined: <HomeOutlined />,
  SettingOutlined: <SettingOutlined />,
  AppstoreOutlined: <AppstoreOutlined />,
  BarChartOutlined: <BarChartOutlined />,
  MenuOutlined: <MenuOutlined />,
};

function menuToTreeNode(item: MenuItem): DataNode {
  return {
    key: item.id,
    title: (
      <Space size={4}>
        {ICON_MAP[item.icon] ?? <AppstoreOutlined />}
        <Text style={{ fontSize: 13 }}>{item.name}</Text>
        {item.path && <Text type="secondary" style={{ fontSize: 11 }}>{item.path}</Text>}
      </Space>
    ),
    children: item.children?.map(menuToTreeNode),
  };
}

function Demo() {
  const { user } = useAuthStore();
  const [menuData, setMenuData] = useState<MenuResponse | null>(null);
  const [allPerms, setAllPerms] = useState<AllPermsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchMenu = useCallback(async () => {
    setLoading(true);
    try {
      const [menuRes, permsRes] = await Promise.all([
        client.get<MenuResponse>('/dynmenu/menus'),
        client.get<AllPermsResponse>('/dynmenu/all-permissions'),
      ]);
      setMenuData(menuRes.data);
      setAllPerms(permsRes.data);
    } catch {
      message.error('获取菜单失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchMenu(); }, [fetchMenu]);

  if (loading || !menuData) return <div style={{ padding: 40, textAlign: 'center' }}><Spin /></div>;

  const treeData = menuData.menus.map(menuToTreeNode);
  const myPerms = new Set<string>();
  for (const r of (user?.roles ?? [])) {
    for (const p of (allPerms?.role_permissions[r] ?? [])) myPerms.add(p);
  }

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="演示说明"
        description="后端根据当前用户角色，动态过滤并返回可访问的菜单树和按钮级权限码。切换账号（admin/user）登录可看到不同的菜单结构。"
      />

      <Row gutter={[16, 16]}>
        {/* 当前用户菜单树 */}
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={
              <Space>
                <MenuOutlined />
                当前用户菜单树
                <Tag color="blue">{menuData.total_visible} 个菜单</Tag>
                <Tag color="purple">{menuData.total_buttons} 个按钮权限</Tag>
              </Space>
            }
          >
            <div style={{ marginBottom: 8 }}>
              <Space>
                <Text type="secondary" style={{ fontSize: 12 }}>角色：</Text>
                {menuData.role.map(r => <Tag key={r} color={r === 'admin' ? 'purple' : 'blue'}>{r}</Tag>)}
              </Space>
            </div>
            {treeData.length === 0
              ? <Text type="secondary">无可访问菜单</Text>
              : <Tree treeData={treeData} defaultExpandAll showLine={{ showLeafIcon: false }} />
            }
            <div style={{ marginTop: 12, borderTop: '1px dashed #e5e7eb', paddingTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>按钮级权限：</Text>
              <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {menuData.button_permissions.map(p => (
                  <Tag key={p} color="green" icon={<UnlockOutlined />} style={{ fontSize: 11 }}>{p}</Tag>
                ))}
                {menuData.button_permissions.length === 0 && (
                  <Text type="secondary" style={{ fontSize: 11 }}>无按钮权限</Text>
                )}
              </div>
            </div>
          </Card>
        </Col>

        {/* 各角色权限对比 */}
        <Col xs={24} lg={12}>
          <Card size="small" title="各角色权限对比（系统全量）">
            {allPerms && Object.entries(allPerms.role_permissions).map(([role, perms]) => (
              <div key={role} style={{ marginBottom: 12 }}>
                <div style={{ marginBottom: 6 }}>
                  <Tag color={role === 'admin' ? 'purple' : role === 'manager' ? 'blue' : 'default'}>
                    {role}
                  </Tag>
                  <Text type="secondary" style={{ fontSize: 11 }}>共 {perms.length} 个权限</Text>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                  {perms.map(p => (
                    <Tag
                      key={p}
                      icon={myPerms.has(p) ? <UnlockOutlined /> : <LockOutlined />}
                      color={myPerms.has(p) ? 'green' : 'default'}
                      style={{ fontSize: 10, margin: 0 }}
                    >
                      {p}
                    </Tag>
                  ))}
                </div>
              </div>
            ))}
          </Card>
        </Col>
      </Row>

      <Card size="small" title="前端实现要点">
        <Row gutter={16}>
          {[
            ['菜单获取时机', '登录成功后立即请求 /dynmenu/menus，缓存到 store'],
            ['动态 addRoute', 'router.addRoute(parentRoute, { path, component }) 按需注册路由'],
            ['按钮权限指令', 'v-permission="order:export" / hasPermission(code) 控制按钮可见性'],
            ['路由守卫', '404 替换路由：无权限路径直接 redirect /403，不暴露路由存在'],
            ['刷新处理', 'localStorage 缓存菜单 + 版本号，切换角色/登出后清除重拉'],
            ['后端过滤', '只返回有权限的节点，前端不做二次过滤（防止前端绕过）'],
          ].map(([k, v]) => (
            <Col span={12} key={k} style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 12 }}>
                <Tag style={{ marginBottom: 2 }}>{k}</Tag>
                <br /><Text type="secondary">{v}</Text>
              </div>
            </Col>
          ))}
        </Row>
      </Card>
    </Space>
  );
}

export default function DynMenuPage() {
  return <SceneShell title="动态菜单权限路由" icon="🗂️" demo={<Demo />} doc={doc} steps={steps} />;
}
