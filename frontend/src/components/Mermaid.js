import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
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
export default function Mermaid({ chart }) {
    const ref = useRef(null);
    const [svg, setSvg] = useState('');
    const [error, setError] = useState(null);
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
            if (!cancelled)
                setError(String(e?.message ?? e));
        });
        return () => {
            cancelled = true;
        };
    }, [chart]);
    if (error) {
        return (_jsxs("pre", { style: { background: '#fef2f2', color: '#991b1b', padding: 12, borderRadius: 4, fontSize: 12 }, children: ["Mermaid \u6E32\u67D3\u5931\u8D25: ", error, '\n', chart] }));
    }
    return (_jsx("div", { ref: ref, style: {
            background: '#fafafa',
            border: '1px solid #e5e7eb',
            borderRadius: 8,
            padding: 16,
            margin: '12px 0',
            overflow: 'auto',
            textAlign: 'center',
        }, dangerouslySetInnerHTML: { __html: svg } }));
}
