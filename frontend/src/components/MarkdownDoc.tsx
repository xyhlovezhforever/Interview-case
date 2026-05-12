import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import Mermaid from './Mermaid';

interface Props {
  source: string;
  compact?: boolean;   // 紧凑模式: 适配侧栏窄区域
}

export default function MarkdownDoc({ source, compact }: Props) {
  return (
    <div className={compact ? 'scene-doc scene-doc-compact' : 'scene-doc'}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ inline, className, children, ...props }: any) {
            const match = /language-(\w+)/.exec(className || '');
            if (inline || !match) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }
            const lang = match[1];
            const content = String(children).replace(/\n$/, '');
            if (lang === 'mermaid') {
              return <Mermaid chart={content} />;
            }
            return (
              <SyntaxHighlighter style={vscDarkPlus} language={lang} PreTag="div">
                {content}
              </SyntaxHighlighter>
            );
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
