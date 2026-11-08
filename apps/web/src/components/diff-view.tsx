import { ChevronRight, ChevronsUpDown, File, FileCode, Folder } from "lucide-react";
import {
  type ComponentProps,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactNode,
  useMemo,
} from "react";
import { useHighlightedCode } from "../hooks/use-highlighted-code.ts";
import {
  type DiffFile,
  type DiffLine,
  type FileCategory,
  fileCategory,
  hunkWordRanges,
  languageForPath,
  type ParsedDiff,
  sideBySideRows,
  splitPath,
  type WordRanges,
} from "../lib/coding/diff.ts";
import { cn } from "../lib/utils.ts";
import { CodeBlockCopyButton } from "./ui/code-block.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible.tsx";

/** 文件名前的小图标：认得语言的用代码图标，其余用普通文件图标。 */
function DiffFileIcon({ path }: { path: string }) {
  const Icon = languageForPath(path) === "text" ? File : FileCode;
  return <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />;
}

/** 绿色 +N、红色 −M，哪个是 0 就不显示。 */
export function DiffStat({
  additions,
  deletions,
  className,
}: {
  additions: number;
  deletions: number;
  className?: string;
}) {
  return (
    <span className={cn("flex shrink-0 gap-1 font-mono text-xs tabular-nums", className)}>
      {additions > 0 && (
        <span aria-hidden="true" className="text-diff-added">
          +{additions}
        </span>
      )}
      {deletions > 0 && (
        <span aria-hidden="true" className="text-diff-removed">
          −{deletions}
        </span>
      )}
      <span className="sr-only">{`新增 ${additions} 行，删除 ${deletions} 行`}</span>
    </span>
  );
}

/** 文件名 + 灰色目录。目录太长时截断。 */
function DiffPath({ path, className }: { path: string; className?: string }) {
  const { name, dir } = splitPath(path);
  return (
    <span className={cn("flex min-w-0 items-baseline gap-1.5", className)} title={path}>
      <span className="shrink-0 truncate">{name}</span>
      {dir && <span className="min-w-0 truncate text-xs text-muted-foreground">{dir}</span>}
    </span>
  );
}

/** 一个改动文件：顶上一行文件头（可折叠），下面是带新旧行号的改动行。 */
export type DiffViewOptions = {
  /** 新旧两边左右并排，而不是上下交替。 */
  sideBySide: boolean;
  /** 长行折到下一行；关掉时横向滚动。 */
  wrap: boolean;
  /** 一对改过的行里，再把具体变了的字词加深标出来。 */
  wordDiff: boolean;
};

export const DEFAULT_DIFF_VIEW: DiffViewOptions = { sideBySide: false, wrap: true, wordDiff: true };

export function DiffFileSection({
  file,
  diff,
  open,
  onOpenChange,
  options = DEFAULT_DIFF_VIEW,
  className,
  ...props
}: {
  file: DiffFile;
  diff: ParsedDiff;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options?: DiffViewOptions;
} & Omit<ComponentProps<"section">, "children">) {
  return (
    <Collapsible asChild open={open} onOpenChange={onOpenChange}>
      <section className={cn("border-b border-border", className)} {...props}>
        <div className="sticky top-0 z-10 flex h-9 items-center gap-2 border-b border-border bg-muted pr-2 pl-1">
          <CollapsibleTrigger className="group/diff-trigger flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-sm pl-1 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/diff-trigger:rotate-90"
            />
            <DiffFileIcon path={file.path} />
            <DiffPath path={file.path} />
          </CollapsibleTrigger>
          <DiffStat additions={diff.additions} deletions={diff.deletions} />
          <CodeBlockCopyButton value={file.patch} aria-label="复制差异" title="复制差异" />
        </div>
        <CollapsibleContent>
          <DiffBody file={file} diff={diff} options={options} />
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

const lineTone: Record<DiffLine["type"], string> = {
  context: "border-transparent",
  added: "border-diff-added bg-diff-added/15",
  removed: "border-diff-removed bg-diff-removed/15",
};

const wordTone: Record<DiffLine["type"], string> = {
  context: "",
  added: "rounded-sm bg-diff-added/40",
  removed: "rounded-sm bg-diff-removed/40",
};

// 每 CHUNK 行包成一块，配合 content-visibility，屏幕外的块不参与排版。
// 拖动面板宽度时只重排看得见的几块，长 diff 也不卡。
const CHUNK = 50;
const TAB_SIZE = 4;

/** 估一行代码占几个字符宽：制表符按 TAB_SIZE，中日韩等宽字符按 2。不换行时用它定横向宽度。 */
function displayWidth(text: string) {
  let width = 0;
  for (const char of text) {
    if (char === "\t") width += TAB_SIZE - (width % TAB_SIZE);
    else width += (char.codePointAt(0) ?? 0) >= 0x1100 ? 2 : 1;
  }
  return width;
}

function chunked<T>(items: T[]) {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) chunks.push(items.slice(i, i + CHUNK));
  return chunks;
}

function Chunk({ rows, children }: { rows: number; children: ReactNode }) {
  return (
    <div style={{ contentVisibility: "auto", containIntrinsicSize: `auto calc(${rows} * 1lh)` }}>
      {children}
    </div>
  );
}

/**
 * 在高亮好的一行上，把 ranges 覆盖的字符再包一层底色。
 * 高亮结果是一串 <span>（每个是一个词法片段），没加载完时是纯文本，两种都要能切。
 */
function markRanges(node: ReactNode, ranges: WordRanges | undefined, className: string) {
  if (!ranges?.length) return node;
  const parts = Array.isArray(node) ? node : [node];
  const out: ReactNode[] = [];
  let offset = 0;
  parts.forEach((part, partIndex) => {
    const element = isValidElement<{ children?: unknown }>(part) ? part : null;
    const content = element ? String(element.props.children ?? "") : String(part ?? "");
    const start = offset;
    offset += content.length;
    const pieces: [string, boolean][] = [];
    let position = 0;
    for (const [from, to] of ranges) {
      const a = Math.max(from - start, position);
      const b = Math.min(to - start, content.length);
      if (b <= a) continue;
      if (a > position) pieces.push([content.slice(position, a), false]);
      pieces.push([content.slice(a, b), true]);
      position = b;
    }
    if (position < content.length) pieces.push([content.slice(position), false]);
    pieces.forEach(([text, marked], pieceIndex) => {
      const key = `${partIndex}-${pieceIndex}`;
      const inner = marked ? (
        <span key="mark" className={className}>
          {text}
        </span>
      ) : (
        text
      );
      out.push(
        element ? cloneElement(element, { key }, inner) : <Fragment key={key}>{inner}</Fragment>,
      );
    });
  });
  return out;
}

function DiffBody({
  file,
  diff,
  options,
}: {
  file: DiffFile;
  diff: ParsedDiff;
  options: DiffViewOptions;
}) {
  const lines = diff.hunks.flatMap((hunk) => hunk.lines);
  const highlighted = useHighlightedCode(
    lines.map((line) => line.text).join("\n"),
    languageForPath(file.path),
  );
  // 每段在整份行列表里的起点，以及每段里要标的字词。
  const hunks = useMemo(() => {
    let start = 0;
    return diff.hunks.map((hunk) => {
      const entry = {
        hunk,
        start,
        words: options.wordDiff ? hunkWordRanges(hunk.lines) : new Map<number, WordRanges>(),
        rows: options.sideBySide ? sideBySideRows(hunk.lines) : [],
      };
      start += hunk.lines.length;
      return entry;
    });
  }, [diff, options.wordDiff, options.sideBySide]);
  const maxWidth = useMemo(
    () =>
      options.wrap ? 0 : lines.reduce((max, line) => Math.max(max, displayWidth(line.text)), 0),
    [lines, options.wrap],
  );

  if (diff.binary) return <DiffNote>二进制文件，不显示内容。</DiffNote>;
  if (!lines.length) return <DiffNote>没有可显示的行改动（可能只是改名或改了权限）。</DiffNote>;

  // 行号栏宽度按这个文件里最大的行号算，每行各自排版，不用跨行对齐（grid/subgrid 会让整份 diff 一起重排）。
  const digits = String(
    lines.reduce((max, line) => Math.max(max, line.oldLine ?? 0, line.newLine ?? 0), 0),
  ).length;
  const number = `calc(${digits}ch + 1.25rem)`;
  const numberWidth = { width: number };
  // 不换行时，内容区的最小宽度要提前算好：屏幕外的块不排版，没法靠它们把宽度撑开。
  const codeWidth = `${maxWidth}ch + 1rem`;
  const minWidth = options.wrap
    ? undefined
    : options.sideBySide
      ? `calc(2 * (${number} + ${codeWidth} + 2px))`
      : `calc(2 * ${number} + ${codeWidth} + 2px)`;

  const code = (line: DiffLine, index: number, words: Map<number, WordRanges>, local: number) => (
    <span
      className={cn(
        "min-w-0 flex-1 pr-4",
        options.wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
      )}
    >
      {line.text ? markRanges(highlighted[index], words.get(local), wordTone[line.type]) : "\n"}
    </span>
  );

  return (
    <div data-selectable className={cn("font-mono text-xs", !options.wrap && "overflow-x-auto")}>
      <div style={{ minWidth, tabSize: TAB_SIZE }}>
        {hunks.map(({ hunk, start, words, rows }, hunkIndex) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 段落按顺序展示，没有独立 ID。
          <div key={hunkIndex}>
            {hunk.skippedBefore > 0 && (
              <div className="flex items-center gap-1.5 bg-muted/50 px-3 py-1.5 font-sans text-muted-foreground select-none">
                <ChevronsUpDown aria-hidden="true" className="size-3.5" />
                {hunk.skippedBefore} 行未修改
              </div>
            )}
            {options.sideBySide
              ? chunked(rows).map((chunk, chunkIndex) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 按固定行数切块，顺序不变。
                  <Chunk key={chunkIndex} rows={chunk.length}>
                    {chunk.map(({ left, right }) => (
                      <div key={`${left}-${right}`} className="flex">
                        {[
                          { local: left, lineNo: "oldLine" as const },
                          { local: right, lineNo: "newLine" as const },
                        ].map(({ local, lineNo }) => {
                          const line = local === undefined ? undefined : hunk.lines[local];
                          return (
                            <div
                              key={lineNo}
                              className={cn(
                                "flex min-w-0 flex-1 basis-0 border-l-2",
                                line ? lineTone[line.type] : "border-transparent bg-muted/40",
                              )}
                            >
                              <span
                                style={numberWidth}
                                className="shrink-0 pr-3 pl-2 text-right text-muted-foreground tabular-nums select-none"
                              >
                                {line?.[lineNo]}
                              </span>
                              {line &&
                                local !== undefined &&
                                code(line, start + local, words, local)}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </Chunk>
                ))
              : chunked(hunk.lines.map((line, local) => ({ line, local }))).map(
                  (chunk, chunkIndex) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: 按固定行数切块，顺序不变。
                    <Chunk key={chunkIndex} rows={chunk.length}>
                      {chunk.map(({ line, local }) => (
                        <div
                          key={local}
                          data-diff-line={line.type}
                          className={cn("flex border-l-2", lineTone[line.type])}
                        >
                          <span
                            style={numberWidth}
                            className="shrink-0 pr-2 pl-3 text-right text-muted-foreground tabular-nums select-none"
                          >
                            {line.oldLine}
                          </span>
                          <span
                            style={numberWidth}
                            className="shrink-0 pr-3 pl-2 text-right text-muted-foreground tabular-nums select-none"
                          >
                            {line.newLine}
                          </span>
                          {code(line, start + local, words, local)}
                        </div>
                      ))}
                    </Chunk>
                  ),
                )}
          </div>
        ))}
      </div>
    </div>
  );
}

function DiffNote({ children }: { children: string }) {
  return <p className="px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

export type DiffListOptions = {
  /** 同一个目录的文件放在一起，上面一行目录名。 */
  groupByFolder: boolean;
  /** 把测试、构建、生成的文件各自分一组放到后面。 */
  separateKinds: boolean;
};

const CATEGORY_ORDER: FileCategory[] = ["source", "test", "build", "generated"];
const CATEGORY_LABEL: Record<FileCategory, string> = {
  source: "源文件",
  test: "测试文件",
  build: "构建文件",
  generated: "生成的文件",
};

type ListFile = { path: string; additions: number; deletions: number };
export type DiffListSection = {
  label?: string;
  folders: { dir?: string; files: ListFile[] }[];
};

/** 按选项把文件分组。改动区也按这个顺序排，跟清单对得上。 */
export function groupDiffFiles<T extends { path: string }>(
  files: T[],
  { groupByFolder, separateKinds }: DiffListOptions,
): { label?: string; folders: { dir?: string; files: T[] }[] }[] {
  const byCategory = separateKinds
    ? CATEGORY_ORDER.map((category) => ({
        label: CATEGORY_LABEL[category],
        files: files.filter((file) => fileCategory(file.path) === category),
      })).filter((section) => section.files.length)
    : [{ label: undefined, files }];
  // 只有源文件一组时不显示组名。
  const single = byCategory.length === 1;
  return byCategory.map(({ label, files: sectionFiles }) => {
    if (!groupByFolder)
      return { label: single ? undefined : label, folders: [{ files: sectionFiles }] };
    const folders = new Map<string, T[]>();
    for (const file of sectionFiles) {
      const { dir } = splitPath(file.path);
      folders.set(dir, [...(folders.get(dir) ?? []), file]);
    }
    return {
      label: single ? undefined : label,
      folders: [...folders]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dir, folderFiles]) => ({ dir: dir || "（根目录）", files: folderFiles })),
    };
  });
}

/** 紧凑的改动文件清单：图标、文件名、目录、增删数。点一下跳到对应文件。 */
export function DiffFileList({
  files,
  onSelect,
  options = { groupByFolder: false, separateKinds: false },
}: {
  files: ListFile[];
  onSelect: (path: string) => void;
  options?: DiffListOptions;
}) {
  const sections = groupDiffFiles(files, options);
  return (
    <div className="flex flex-col py-1">
      {sections.map((section, sectionIndex) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 分组顺序固定。
        <div key={sectionIndex}>
          {section.label && (
            <p className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
              {section.label}
            </p>
          )}
          {section.folders.map((folder, folderIndex) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 目录已排好序。
            <ul key={folderIndex} aria-label={folder.dir}>
              {folder.dir && (
                <li
                  className="flex h-7 min-w-0 items-center gap-2 px-3 text-xs text-muted-foreground"
                  title={folder.dir}
                >
                  <Folder aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate">{folder.dir}</span>
                </li>
              )}
              {folder.files.map(({ path, additions, deletions }) => (
                <li key={path}>
                  <button
                    type="button"
                    onClick={() => onSelect(path)}
                    className={cn(
                      "flex h-7 w-full min-w-0 items-center gap-2 rounded-sm pr-3 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent",
                      folder.dir ? "pl-8" : "pl-3",
                    )}
                  >
                    <DiffFileIcon path={path} />
                    {folder.dir ? (
                      <span className="min-w-0 flex-1 truncate" title={path}>
                        {splitPath(path).name}
                      </span>
                    ) : (
                      <DiffPath path={path} className="flex-1" />
                    )}
                    <DiffStat additions={additions} deletions={deletions} />
                  </button>
                </li>
              ))}
            </ul>
          ))}
        </div>
      ))}
    </div>
  );
}
