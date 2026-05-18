import { jsx as _jsx } from "react/jsx-runtime";
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import Mermaid from './Mermaid';
export default function MarkdownDoc({ source, compact }) {
    return (_jsx("div", { className: compact ? 'scene-doc scene-doc-compact' : 'scene-doc', children: _jsx(ReactMarkdown, { remarkPlugins: [remarkGfm], components: {
                code({ inline, className, children, ...props }) {
                    const match = /language-(\w+)/.exec(className || '');
                    if (inline || !match) {
                        return (_jsx("code", { className: className, ...props, children: children }));
                    }
                    const lang = match[1];
                    const content = String(children).replace(/\n$/, '');
                    if (lang === 'mermaid') {
                        return _jsx(Mermaid, { chart: content });
                    }
                    return (_jsx(SyntaxHighlighter, { style: vscDarkPlus, language: lang, PreTag: "div", children: content }));
                },
            }, children: source }) }));
}
