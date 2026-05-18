import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, Card, Col, Form, InputNumber, Row,
  Select, Space, Table, Tag, Typography, message,
} from 'antd';
import { AimOutlined, EnvironmentOutlined, RadiusUpleftOutlined, ReloadOutlined } from '@ant-design/icons';
import SceneShell from '@/components/SceneShell';
import client from '@/api/client';
import doc from './doc.md?raw';
import steps from './steps.md?raw';

const { Text } = Typography;

interface Member { name: string; longitude: number; latitude: number }
interface NearbyItem { name: string; distance_km: number; longitude: number; latitude: number }

// 北京主要地标（供快速选择）
const PRESET_CENTERS = [
  { label: '天安门', lng: 116.3912, lat: 39.9075 },
  { label: '三里屯', lng: 116.4551, lat: 39.9223 },
  { label: '望京',   lng: 116.4815, lat: 39.9887 },
  { label: '颐和园', lng: 116.3073, lat: 39.9754 },
  { label: '奥林匹克公园', lng: 116.4677, lat: 40.0060 },
];

// 随机位置（天安门附近 ±0.02 度）
function randomNear(base: { lng: number; lat: number }) {
  return {
    lng: +(base.lng + (Math.random() - 0.5) * 0.04).toFixed(6),
    lat: +(base.lat + (Math.random() - 0.5) * 0.04).toFixed(6),
  };
}

function Demo() {
  const [members, setMembers] = useState<Member[]>([]);
  const [nearby, setNearby] = useState<NearbyItem[]>([]);
  const [distResult, setDistResult] = useState<string>('');
  const [centerLng, setCenterLng] = useState(116.3912);
  const [centerLat, setCenterLat] = useState(39.9075);
  const [radius, setRadius] = useState(5);
  const [checkinName, setCheckinName] = useState('');
  const [checkinLng, setCheckinLng] = useState(116.39);
  const [checkinLat, setCheckinLat] = useState(39.91);
  const [dist1, setDist1] = useState('天安门');
  const [dist2, setDist2] = useState('三里屯');
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  const fetchMembers = useCallback(async () => {
    const { data } = await client.get<{ members: Member[] }>('/geo/members');
    setMembers(data.members);
  }, []);

  useEffect(() => { fetchMembers(); }, [fetchMembers]);

  const setL = (key: string, val: boolean) => setLoading(l => ({ ...l, [key]: val }));

  const checkin = async () => {
    if (!checkinName.trim()) { message.warning('请输入名称'); return; }
    setL('checkin', true);
    try {
      await client.post('/geo/checkin', { name: checkinName.trim(), longitude: checkinLng, latitude: checkinLat });
      message.success(`${checkinName} 签到成功`);
      fetchMembers();
    } finally {
      setL('checkin', false);
    }
  };

  const searchNearby = async () => {
    setL('nearby', true);
    try {
      const { data } = await client.get<{ results: NearbyItem[] }>(
        `/geo/nearby?longitude=${centerLng}&latitude=${centerLat}&radius=${radius}&limit=20`
      );
      setNearby(data.results);
      if (data.results.length === 0) message.info('范围内暂无成员');
    } finally {
      setL('nearby', false);
    }
  };

  const calcDistance = async () => {
    if (dist1 === dist2) { message.warning('请选择不同的两个成员'); return; }
    const { data } = await client.get(`/geo/distance?member1=${encodeURIComponent(dist1)}&member2=${encodeURIComponent(dist2)}`);
    setDistResult(`${dist1} → ${dist2}：${data.distance_km} km（${data.distance_m} m）`);
  };

  const reset = async () => {
    await client.post('/geo/reset');
    setMembers([]); setNearby([]); setDistResult('');
    message.success('已重置，地标将在下次请求时重新预置');
    setTimeout(fetchMembers, 300);
  };

  const memberNames = members.map(m => m.name);

  const nearbyColumns = [
    { title: '排名', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { title: '名称', dataIndex: 'name' },
    {
      title: '距离', dataIndex: 'distance_km',
      render: (v: number) => (
        <Tag color={v < 1 ? 'green' : v < 3 ? 'blue' : 'orange'}>{v} km</Tag>
      ),
    },
    {
      title: '坐标', width: 180,
      render: (_: any, r: NearbyItem) => (
        <Text style={{ fontSize: 11 }} type="secondary">{r.longitude}, {r.latitude}</Text>
      ),
    },
  ];

  const memberColumns = [
    { title: '名称', dataIndex: 'name' },
    { title: '经度', dataIndex: 'longitude', render: (v: number) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: '纬度', dataIndex: 'latitude', render: (v: number) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Alert type="info" showIcon
        message="演示步骤"
        description={
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>从预置地标中选择中心点，点「搜索附近」查看距离排序</li>
            <li>添加自定义签到位置，刷新成员列表</li>
            <li>选两个成员，计算精确距离（GEODIST）</li>
          </ol>
        }
      />

      <Row gutter={[16, 16]}>
        {/* 左：操作区 */}
        <Col xs={24} lg={12}>
          {/* 搜索附近 */}
          <Card size="small" title={<Space><AimOutlined />搜索附近（GEORADIUS）</Space>}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <Select
                style={{ width: '100%' }}
                placeholder="选择中心点（北京地标）"
                options={PRESET_CENTERS.map(p => ({ value: p.label, label: `${p.label}（${p.lng}, ${p.lat}）` }))}
                onChange={(val) => {
                  const p = PRESET_CENTERS.find(x => x.label === val)!;
                  setCenterLng(p.lng); setCenterLat(p.lat);
                }}
              />
              <Space wrap>
                <Space>
                  <Text style={{ fontSize: 12 }}>经度：</Text>
                  <InputNumber value={centerLng} onChange={v => v && setCenterLng(v)} style={{ width: 120 }} size="small" step={0.001} />
                </Space>
                <Space>
                  <Text style={{ fontSize: 12 }}>纬度：</Text>
                  <InputNumber value={centerLat} onChange={v => v && setCenterLat(v)} style={{ width: 120 }} size="small" step={0.001} />
                </Space>
                <Space>
                  <Text style={{ fontSize: 12 }}>半径：</Text>
                  <InputNumber value={radius} onChange={v => v && setRadius(v)} min={0.5} max={50} style={{ width: 80 }} addonAfter="km" size="small" />
                </Space>
                <Button type="primary" icon={<RadiusUpleftOutlined />}
                  loading={loading.nearby} onClick={searchNearby}>
                  搜索附近
                </Button>
              </Space>
            </Space>
          </Card>

          {/* 签到 */}
          <Card size="small" title={<Space><EnvironmentOutlined />添加签到（GEOADD）</Space>} style={{ marginTop: 12 }}>
            <Space wrap>
              <Form.Item style={{ margin: 0 }}>
                <input
                  value={checkinName}
                  onChange={e => setCheckinName(e.target.value)}
                  placeholder="名称（如：我的位置）"
                  style={{ width: 160, padding: '4px 8px', border: '1px solid #d9d9d9', borderRadius: 6, fontSize: 13 }}
                />
              </Form.Item>
              <InputNumber value={checkinLng} onChange={v => v && setCheckinLng(v)} style={{ width: 120 }} placeholder="经度" size="small" step={0.001} />
              <InputNumber value={checkinLat} onChange={v => v && setCheckinLat(v)} style={{ width: 120 }} placeholder="纬度" size="small" step={0.001} />
              <Button onClick={() => {
                const p = randomNear({ lng: centerLng, lat: centerLat });
                setCheckinLng(p.lng); setCheckinLat(p.lat);
              }} size="small">随机位置</Button>
              <Button type="primary" loading={loading.checkin} onClick={checkin}>签到</Button>
            </Space>
          </Card>

          {/* 距离计算 */}
          <Card size="small" title="两点距离（GEODIST）" style={{ marginTop: 12 }}>
            <Space wrap>
              <Select value={dist1} onChange={setDist1} style={{ width: 140 }}
                options={memberNames.map(n => ({ value: n, label: n }))} placeholder="成员1" />
              <Select value={dist2} onChange={setDist2} style={{ width: 140 }}
                options={memberNames.map(n => ({ value: n, label: n }))} placeholder="成员2" />
              <Button onClick={calcDistance}>计算距离</Button>
            </Space>
            {distResult && <Alert type="success" message={distResult} style={{ marginTop: 8 }} />}
          </Card>

          <Button danger icon={<ReloadOutlined />} onClick={reset} style={{ marginTop: 12 }}>重置数据</Button>
        </Col>

        {/* 右：搜索结果 + 成员列表 */}
        <Col xs={24} lg={12}>
          {nearby.length > 0 && (
            <Card size="small" title={`附近成员（${nearby.length} 个，按距离排序）`} style={{ marginBottom: 12 }}>
              <Table size="small" dataSource={nearby} columns={nearbyColumns}
                rowKey="name" pagination={false} scroll={{ y: 200 }} />
            </Card>
          )}
          <Card size="small"
            title={<Space><EnvironmentOutlined />所有成员（{members.length} 个）</Space>}
            extra={<Button size="small" icon={<ReloadOutlined />} onClick={fetchMembers} />}
          >
            <Table size="small" dataSource={members} columns={memberColumns}
              rowKey="name" pagination={false} scroll={{ y: 300 }}
              locale={{ emptyText: '暂无成员（加载中...）' }} />
            <Text type="secondary" style={{ fontSize: 11, marginTop: 8, display: 'block' }}>
              💡 Redis GEO 底层是 Sorted Set，score = GeoHash 编码的 52-bit 整数
            </Text>
          </Card>
        </Col>
      </Row>

      {/* 技术说明 */}
      <Card size="small" title="GeoHash 原理">
        <Row gutter={16}>
          {[
            ['GEOADD', 'O(log N)，将经纬度编码为 GeoHash score 写入 ZSET'],
            ['GEORADIUS', 'O(N+log N)，以中心点为圆心查找半径内所有点'],
            ['GEODIST', 'O(log N)，用 Haversine 公式计算球面距离'],
            ['GeoHash', '将 2D 坐标映射到 1D 字符串，前缀相同的点地理相邻'],
            ['精度', '52-bit 整数精度 ≈ 0.6mm；Base32 12位 ≈ 3.7mm'],
            ['生产扩展', '多边形/不规则范围用 PostGIS；大规模用 ElasticSearch geo_distance'],
          ].map(([k, v]) => (
            <Col span={12} key={k} style={{ marginBottom: 6 }}>
              <Tag style={{ marginBottom: 2 }}>{k}</Tag>
              <br /><Text type="secondary" style={{ fontSize: 12 }}>{v}</Text>
            </Col>
          ))}
        </Row>
      </Card>
    </Space>
  );
}

export default function GeoPage() {
  return <SceneShell title="地理位置（附近的人）" icon="🗺️" demo={<Demo />} doc={doc} steps={steps} />;
}
