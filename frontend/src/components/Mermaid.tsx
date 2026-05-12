import { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';

let _id = 0;

mermaid.initialize({
  startOnLoad: false,
  theme: 'default',
  securityLevel: 'loose',
  flowchart: { htmlLabels: true, curve: 'basis' },
  themeVariables: {
    fontFamily: '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
    primaryColor: '#eef2ff',
    primaryTextColor: '#1e293b',
    primaryBorderColor: '#4f46e5',
    lineColor: '#64748b',
    secondaryColor: '#fef3c7',
    tertiaryColor: '#fff',
  },
});

interface Props {
  chart: string;
}

export default function Mermaid({ chart }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    _id++;
    const id = `mermaid-${_id}`;
    mermaid
      .render(id, chart)
      .then(({ svg }) => {
        if (!cancelled) {
          setSvg(svg);
          setError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(String(e?.message ?? e));
      });
    return () => {
      cancelled = true;
    };
  }, [chart]);

  if (error) {
    return (
      <pre style={{ background: '#fef2f2', color: '#991b1b', padding: 12, borderRadius: 4, fontSize: 12 }}>
        Mermaid 渲染失败: {error}
        {'\n'}
        {chart}
      </pre>
    );
  }

  return (
    <div
      ref={ref}
      style={{
        background: '#fafafa',
        border: '1px solid #e5e7eb',
        borderRadius: 8,
        padding: 16,
        margin: '12px 0',
        overflow: 'auto',
        textAlign: 'center',
      }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
