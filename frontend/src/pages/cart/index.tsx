import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Badge, Button, Card, Col, Empty, InputNumber,
  Row, Space, Statistic, Table, Tag, Typography, message,
} from 'antd';
import {
  DeleteOutlined, MinusOutlined, PlusOutlined,
  ReloadOutlined, ShoppingCartOutlined, SyncOutlined,
} from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface Product {
  id: number;
  name: string;
  price: number;
  stock: number;
  img: string;
}

interface CartItem {
  item_id: string;
  product_id: number;
  name: string;
  price: number;
  stock: number;
  img: string;
  quantity: number;
}

interface CartState {
  items: CartItem[];
  total_qty: number;
  total_price: number;
}

// 本地购物车（模拟未登录状态的 localStorage）
const LOCAL_KEY = 'demo_local_cart';

function loadLocal(): { product_id: number; quantity: number }[] {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch { return []; }
}
function saveLocal(items: { product_id: number; quantity: number }[]) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(items));
}

function Demo() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartState>({ items: [], total_qty: 0, total_price: 0 });
  const [localCart, setLocalCart] = useState<{ product_id: number; quantity: number }[]>(loadLocal());
  const [loading, setLoading] = useState(false);
  const [merging, setMerging] = useState(false);

  const fetchProducts = useCallback(async () => {
    const { data } = await client.get<{ products: Product[] }>('/cart/products');
    setProducts(data.products);
  }, []);

  const fetchCart = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await client.get<CartState>('/cart');
      setCart(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchProducts(); fetchCart(); }, [fetchProducts, fetchCart]);

  // 加入本地购物车（模拟未登录）
  const addLocal = (productId: number) => {
    const next = [...localCart];
    const exist = next.find(i => i.product_id === productId);
    if (exist) { exist.quantity += 1; }
    else { next.push({ product_id: productId, quantity: 1 }); }
    saveLocal(next);
    setLocalCart(next);
    message.info('已加入本地购物车（模拟未登录状态）');
  };

  // 加入服务端购物车
  const addServer = async (productId: number) => {
    try {
      const { data } = await client.post<CartState>('/cart/add', { product_id: productId, quantity: 1 });
      setCart(data);
      message.success('已加购');
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '加购失败');
    }
  };

  const updateQty = async (item_id: string, quantity: number) => {
    try {
      const { data } = await client.put<CartState>(`/cart/update/${item_id}`, { quantity });
      setCart(data);
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '更新失败');
    }
  };

  const removeItem = async (item_id: string) => {
    try {
      const { data } = await client.delete<CartState>(`/cart/remove/${item_id}`);
      setCart(data);
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '删除失败');
    }
  };

  const clearCart = async () => {
    try {
      await client.delete('/cart/clear');
      setCart({ items: [], total_qty: 0, total_price: 0 });
      message.success('已清空');
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '清空失败');
    }
  };

  // 合并本地购物车到服务端
  const mergeCart = async () => {
    if (localCart.length === 0) { message.warning('本地购物车为空'); return; }
    setMerging(true);
    try {
      const { data } = await client.post<CartState & { merged_count: number }>('/cart/merge', { local_items: localCart });
      setCart(data);
      saveLocal([]);
      setLocalCart([]);
      message.success(`合并完成，共合并 ${data.merged_count} 种商品（相同取较大数量）`);
    } catch (e: any) {
      message.error(e?.response?.data?.detail ?? '合并失败');
    } finally {
      setMerging(false);
    }
  };

  const productColumns = [
    { title: '', dataIndex: 'img', width: 40, render: (v: string) => <span style={{ fontSize: 20 }}>{v}</span> },
    { title: '商品', dataIndex: 'name', ellipsis: true },
    { title: '价格', dataIndex: 'price', width: 90, render: (v: number) => `¥${v}` },
    { title: '库存', dataIndex: 'stock', width: 70, render: (v: number) => <Tag color={v < 10 ? 'red' : 'green'}>{v}</Tag> },
    {
      title: '操作', width: 140,
      render: (_: any, r: Product) => (
        <Space>
          <Button size="small" onClick={() => addLocal(r.id)}>+ 本地</Button>
          <Button size="small" type="primary" onClick={() => addServer(r.id)}>+ 服务端</Button>
        </Space>
      ),
    },
  ];

  const cartColumns = [
    { title: '', dataIndex: 'img', width: 36, render: (v: string) => <span style={{ fontSize: 18 }}>{v}</span> },
    { title: '商品', dataIndex: 'name', ellipsis: true },
    { title: '单价', dataIndex: 'price', width: 80, render: (v: number) => `¥${v}` },
    {
      title: '数量', width: 130,
      render: (_: any, r: CartItem) => (
        <Space size={4}>
          <Button size="small" icon={<MinusOutlined />}
            disabled={r.quantity <= 1}
            onClick={() => updateQty(r.item_id, r.quantity - 1)} />
          <InputNumber size="small" min={1} max={r.stock} value={r.quantity}
            onChange={v => v && updateQty(r.item_id, v)}
            style={{ width: 48 }} controls={false} />
          <Button size="small" icon={<PlusOutlined />}
            disabled={r.quantity >= r.stock}
            onClick={() => updateQty(r.item_id, r.quantity + 1)} />
        </Space>
      ),
    },
    { title: '小计', width: 80, render: (_: any, r: CartItem) => <Text strong>¥{(r.price * r.quantity).toFixed(2)}</Text> },
    {
      title: '', width: 40,
      render: (_: any, r: CartItem) => (
        <Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => removeItem(r.item_id)} />
      ),
    },
  ];

  const localTotal = localCart.reduce((s, i) => {
    const p = products.find(p => p.id === i.product_id);
    return s + (p ? p.price * i.quantity : 0);
  }, 0);

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon message="演示步骤"
        description={
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>点「+ 本地」把商品加入本地购物车（模拟未登录/localStorage）</li>
            <li>点「+ 服务端」把商品加入服务端购物车（Redis，持久化）</li>
            <li>点「合并本地到服务端」— 相同商品取最大数量，不超库存</li>
            <li>在服务端购物车调整数量、删除、结算</li>
          </ol>
        }
      />

      <Row gutter={[16, 16]}>
        {/* 左：商品列表 */}
        <Col xs={24} lg={12}>
          <Card size="small" title="商品列表">
            <Table size="small" dataSource={products} rowKey="id" columns={productColumns}
              pagination={false} />
          </Card>
        </Col>

        {/* 右：本地购物车 */}
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={
              <Space>
                <ShoppingCartOutlined />
                本地购物车（localStorage）
                <Badge count={localCart.reduce((s, i) => s + i.quantity, 0)} />
              </Space>
            }
            extra={
              <Button size="small" type="primary" icon={<SyncOutlined />}
                loading={merging} onClick={mergeCart} disabled={localCart.length === 0}>
                合并到服务端
              </Button>
            }
          >
            {localCart.length === 0
              ? <Empty description="点「+ 本地」添加商品" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              : localCart.map(item => {
                  const p = products.find(p => p.id === item.product_id);
                  if (!p) return null;
                  return (
                    <div key={item.product_id} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}>
                      <Space>
                        <span>{p.img}</span>
                        <Text ellipsis style={{ maxWidth: 160 }}>{p.name}</Text>
                      </Space>
                      <Space>
                        <Tag>×{item.quantity}</Tag>
                        <Text>¥{(p.price * item.quantity).toFixed(2)}</Text>
                        <Button size="small" danger type="text" icon={<DeleteOutlined />}
                          onClick={() => {
                            const next = localCart.filter(i => i.product_id !== item.product_id);
                            saveLocal(next); setLocalCart(next);
                          }} />
                      </Space>
                    </div>
                  );
                })
            }
            {localCart.length > 0 && (
              <div style={{ borderTop: '1px dashed #e5e7eb', paddingTop: 8, textAlign: 'right', fontSize: 13 }}>
                小计：<Text strong>¥{localTotal.toFixed(2)}</Text>
              </div>
            )}
          </Card>
        </Col>
      </Row>

      {/* 服务端购物车 */}
      <Card
        size="small"
        title={
          <Space>
            <ShoppingCartOutlined style={{ color: '#4f46e5' }} />
            服务端购物车（Redis）
            <Badge count={cart.total_qty} color="#4f46e5" />
          </Space>
        }
        extra={
          <Space>
            <Button size="small" icon={<ReloadOutlined />} onClick={fetchCart} loading={loading}>刷新</Button>
            <Button size="small" danger onClick={clearCart} disabled={cart.items.length === 0}>清空</Button>
          </Space>
        }
      >
        {cart.items.length === 0
          ? <Empty description="点「+ 服务端」或合并本地购物车" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          : (
            <>
              <Table size="small" dataSource={cart.items} rowKey="item_id" columns={cartColumns}
                pagination={false} loading={loading} />
              <div style={{ textAlign: 'right', padding: '12px 0 0', borderTop: '1px solid #f0f0f0', marginTop: 8 }}>
                <Space size="large">
                  <Statistic title="总数量" value={cart.total_qty} suffix="件" valueStyle={{ fontSize: 16 }} />
                  <Statistic title="合计" value={cart.total_price} prefix="¥" precision={2}
                    valueStyle={{ fontSize: 20, color: '#dc2626', fontWeight: 700 }} />
                  <Button type="primary" size="large" disabled={cart.items.length === 0}>去结算</Button>
                </Space>
              </div>
            </>
          )
        }
      </Card>
    </Space>
  );
}

export default function CartPage() {
  return <SceneShell title="电商购物车" icon="🛒" demo={<Demo />} doc={doc} steps={steps} />;
}
