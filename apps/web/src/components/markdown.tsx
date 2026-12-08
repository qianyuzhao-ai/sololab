import ReactMarkdown, { type Components, defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";

const ROOT_FILE_LINE_RE = /^[^/:?#\s]+\.[^/:?#\s]+:\d+(?::\d+)?(?:[?#].*)?$/;

/**
 * 过滤 Markdown 里的链接地址。
 * react-markdown 默认只放行 http/mailto 等常见协议，会把 file:// 和根目录文件:行号 清空；
 * 这里只对链接（href）补充放行这两类文件写法，图片 src 与危险协议（如 javascript:）继续拦截。
 */
export function transformMarkdownUrl(url: string, key = "href"): string {
  const safe = defaultUrlTransform(url);
  if (safe) return safe;
  if (key !== "href") return "";
  const trimmed = url.trim();
  if (/^file:\/\//i.test(trimmed) || ROOT_FILE_LINE_RE.test(trimmed)) {
    return trimmed;
  }
  return "";
}

import { useHighlightedCode } from "../hooks/use-highlighted-code.ts";
import { useT } from "../lib/i18n/index.ts";
import { cn } from "../lib/utils.ts";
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
  const { t } = useT();
  const lines = useHighlightedCode(code, lang);
  return (
    <CodeBlock className="my-3.5 bg-accent">
      <CodeBlockHeader>
        <CodeBlockTitle>{lang || t("markdown.codeFallbackTitle")}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton
            value={code}
            type="button"
            aria-label={t("markdown.copyCode")}
            title={t("markdown.copyCode")}
          />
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
  h1: ({ children }) => (
    <h3 className="mt-6 mb-2.5 text-xl leading-snug font-semibold tracking-tight">{children}</h3>
  ),
  h2: ({ children }) => (
    <h3 className="mt-5 mb-2 text-lg leading-snug font-semibold tracking-tight">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-4 mb-1.5 text-base leading-snug font-semibold">{children}</h4>
  ),
  h4: ({ children }) => (
    <h5 className="mt-3.5 mb-1 text-sm leading-snug font-semibold">{children}</h5>
  ),
  h5: ({ children }) => (
    <h6 className="mt-3 mb-1 text-sm leading-snug font-medium text-muted-foreground">{children}</h6>
  ),
  h6: ({ children }) => (
    <h6 className="mt-3 mb-1 text-sm leading-snug font-medium text-muted-foreground">{children}</h6>
  ),
  p: ({ children }) => <p className="my-3">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  ul: ({ children, className }) => {
    const isTaskList = className?.includes("contains-task-list");
    return (
      <ul
        className={cn(
          "my-3 [li>&]:mt-1.5 [li>&]:mb-3",
          isTaskList ? "list-none pl-1" : "list-disc pl-6 marker:text-muted-foreground",
        )}
      >
        {children}
      </ul>
    );
  },
  ol: ({ children }) => (
    <ol className="my-3 list-decimal pl-6 marker:text-muted-foreground marker:tabular-nums [li>&]:mt-1.5 [li>&]:mb-3">
      {children}
    </ol>
  ),
  li: ({ children, className }) => {
    const isTaskItem = className?.includes("task-list-item");
    return (
      <li
        className={cn(
          "my-1.5 [&>p]:my-1.5 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0",
          !isTaskItem && "pl-1",
        )}
      >
        {children}
      </li>
    );
  },
  input: ({ type, checked, disabled }) =>
    type === "checkbox" ? (
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        readOnly
        className="mr-2 size-3.5 translate-y-0.5 accent-primary"
      />
    ) : null,
  a: ({ children, href }) => (
    <a data-slot="markdown-link" href={href || undefined} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  ),
  img: ({ src, alt, title }) => (
    <img src={src} alt={alt ?? ""} title={title} className="max-w-full rounded-md" />
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-3.5 border-l-[3px] border-muted-foreground/45 py-0.5 pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-3.5">
      <Table>{children}</Table>
    </div>
  ),
  thead: ({ children }) => <TableHeader>{children}</TableHeader>,
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow>{children}</TableRow>,
  th: ({ children, style }) => <TableHead style={style}>{children}</TableHead>,
  td: ({ children, style }) => (
    <TableCell className="whitespace-normal" style={style}>
      {children}
    </TableCell>
  ),
  hr: () => <hr className="my-5 border-border" />,
  // 行内代码。代码块在 pre 里单独处理。
  code: ({ children }) => (
    <code data-slot="inline-code" className="break-words">
      {children}
    </code>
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
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div
      data-slot="markdown"
      data-selectable
      className={cn("break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0", className)}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={transformMarkdownUrl}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
