import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { useHighlightedCode } from "../hooks/use-highlighted-code.ts";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "./ui/code-block.tsx";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table.tsx";

function MarkdownCodeBlock({ lang, code }: { lang: string; code: string }) {
  const lines = useHighlightedCode(code, lang);
  return (
    <CodeBlock className="my-2 bg-accent">
      <CodeBlockHeader>
        <CodeBlockTitle>{lang || "代码"}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} type="button" aria-label="复制代码" title="复制代码" />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent className="m-0 text-sm">
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 代码行在流式生成时只追加，修改内容时复用行节点
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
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
  table: ({ children }) => <Table className="my-2">{children}</Table>,
  thead: ({ children }) => <TableHeader>{children}</TableHeader>,
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow>{children}</TableRow>,
  th: ({ children, style }) => <TableHead style={style}>{children}</TableHead>,
  td: ({ children, style }) => (
    <TableCell className="whitespace-normal" style={style}>
      {children}
    </TableCell>
  ),
  hr: () => <hr className="my-3 border-border" />,
  // 行内代码。代码块在 pre 里单独处理。
  code: ({ children }) => (
    <code className="rounded-sm bg-accent px-1 py-0.5 font-mono text-sm">{children}</code>
  ),
  pre: ({ children }) => {
    const child = Array.isArray(children) ? children[0] : children;
    const props = (child as { props?: { className?: string; children?: unknown } })?.props ?? {};
    const lang = /language-([\w-]+)/.exec(props.className ?? "")?.[1] ?? "";
    return <MarkdownCodeBlock lang={lang} code={String(props.children ?? "").replace(/\n$/, "")} />;
  },
};

/**
 * 渲染 agent 回复里的 Markdown：标题、列表、表格、代码块、引用、链接（GitHub 风格）。
 * 不渲染原始 HTML（react-markdown 默认就会跳过），模型回复里夹的 HTML 当普通文字显示。
 */
export function Markdown({ text }: { text: string }) {
  return (
    <div data-selectable className="break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
