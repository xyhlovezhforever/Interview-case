import { Result } from 'antd';

export default function Placeholder({ title }: { title: string }) {
  return (
    <div style={{ padding: 48 }}>
      <Result status="info" title={title} subTitle="该场景将在后续 Phase 中实现 — 详见根目录 README。" />
    </div>
  );
}
