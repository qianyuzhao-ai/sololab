import { useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** 代码块：等宽字体、accent 底，右上角语言名和复制按钮。代码高亮（Shiki）以后再加。 */
function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-2 overflow-hidden rounded-md bg-accent">
      <div className="flex items-center justify-between px-3.5 pt-2 text-xs text-muted-foreground">
        <span>{lang || "代码"}</span>
        <button
          type="button"
          className="hover:text-foreground"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "已复制" : "复制"}
        </button>
      </div>
      <pre className="m-0 overflow-x-auto px-3.5 pt-1.5 pb-3 font-mono text-sm">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const components: Components = {
  h1: ({ children }) => <h3 className="mt-3 mb-1 text-lg font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-3 mb-1 text-lg font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1 text-base font-semibold">{children}</h4>,
  p: ({ children }) => <p className="my-1.5">{children}</p>,
  ul: ({ children }) => (
    <ul className="my-1.5 list-disc pl-5 marker:text-muted-foreground">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-1.5 list-decimal pl-5 marker:text-muted-foreground">{children}</ol>
  ),
  li: ({ children }) => <li className="my-0.5">{children}</li>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer noopener" className="text-primary underline">
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-border border-l-[3px] pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-accent text-muted-foreground">{children}</thead>,
  th: ({ children }) => <th className="px-3 py-2 text-left font-normal">{children}</th>,
  td: ({ children }) => <td className="border-border border-t px-3 py-2">{children}</td>,
  hr: () => <hr className="my-3 border-border" />,
  // 行内代码。代码块在 pre 里单独处理。
  code: ({ children }) => (
    <code className="rounded-sm bg-accent px-1 py-0.5 font-mono text-sm">{children}</code>
  ),
  pre: ({ children }) => {
    const child = Array.isArray(children) ? children[0] : children;
    const props = (child as { props?: { className?: string; children?: unknown } })?.props ?? {};
    const lang = /language-([\w-]+)/.exec(props.className ?? "")?.[1] ?? "";
    return <CodeBlock lang={lang} code={String(props.children ?? "").replace(/\n$/, "")} />;
  },
};

/**
 * 渲染 agent 回复里的 Markdown：标题、列表、表格、代码块、引用、链接（GitHub 风格）。
 * 不渲染原始 HTML（react-markdown 默认就会跳过），模型回复里夹的 HTML 当普通文字显示。
 */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
