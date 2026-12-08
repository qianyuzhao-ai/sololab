import { createCodeBlockSpec, plainContentToString } from "@blocknote/core";
import { createReactBlockSpec, type ReactCustomBlockRenderProps } from "@blocknote/react";
import { Check, ChevronsDownUp, ChevronsUpDown, Copy, WrapText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { noteCodeLanguages } from "./note-code-languages.ts";

const officialCodeBlock = createCodeBlockSpec();

/** 折叠状态按块 id 记在本地存储，不写进笔记正文结构，导出和 Markdown 转换不受影响。 */
const COLLAPSED_STORAGE_PREFIX = "sololab.notes.codeCollapsed:";

function readCodeCollapsed(id: string): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_STORAGE_PREFIX + id) === "1";
  } catch {
    return false;
  }
}

function writeCodeCollapsed(id: string, collapsed: boolean) {
  try {
    const key = COLLAPSED_STORAGE_PREFIX + id;
    if (collapsed) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    // 本地存储不可用时只在当前会话保持折叠状态。
  }
}

/** 统计代码行数，末尾单个换行不额外算作一行。 */
export function countCodeLines(text: string): number {
  if (!text) return 0;
  const normalized = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (!normalized) return 1;
  return normalized.split("\n").length;
}

function NoteCodeBlock({
  block,
  editor,
  contentRef,
}: ReactCustomBlockRenderProps<typeof officialCodeBlock.config>) {
  const { t } = useT();
  const [wrap, setWrap] = useState(false);
  const [collapsed, setCollapsed] = useState(() => readCodeCollapsed(block.id));
  const [copied, setCopied] = useState(false);
  const resetCopied = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  useEffect(() => () => clearTimeout(resetCopied.current), []);

  const updateCollapsed = (next: boolean) => {
    setCollapsed(next);
    writeCodeCollapsed(block.id, next);
  };

  // 光标从外部通过方向键等移进折叠的代码块时自动展开，避免光标落入隐藏区域。
  useEffect(() => {
    const isInside = () => {
      try {
        return editor.getTextCursorPosition().block.id === block.id;
      } catch {
        return false;
      }
    };
    let wasInside = isInside();
    return editor.onSelectionChange(() => {
      const inside = isInside();
      if (inside && !wasInside && collapsedRef.current) {
        setCollapsed(false);
        writeCodeCollapsed(block.id, false);
      }
      wasInside = inside;
    });
  }, [editor, block.id]);

  const copyCode = async () => {
    try {
      const current = editor.getBlock(block.id);
      if (!current) return;
      await navigator.clipboard.writeText(plainContentToString(current.content));
      setCopied(true);
      clearTimeout(resetCopied.current);
      resetCopied.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("notes.code.copyError"));
    }
  };

  const lineCount = collapsed
    ? countCodeLines(plainContentToString(editor.getBlock(block.id)?.content ?? block.content))
    : 0;

  return (
    <div className="note-code-block" data-wrap={wrap} data-collapsed={collapsed}>
      <div
        className={
          collapsed
            ? "flex items-center justify-between gap-2 px-3 py-1.5"
            : "flex items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5"
        }
        contentEditable={false}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Select
            value={block.props.language}
            disabled={!editor.isEditable}
            onValueChange={(language) => editor.updateBlock(block, { props: { language } })}
          >
            <SelectTrigger
              size="sm"
              className="h-7 max-w-48 border-0 bg-transparent px-1.5 text-xs text-muted-foreground shadow-none hover:text-foreground"
              aria-label={t("notes.code.languageAria")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!Object.hasOwn(noteCodeLanguages, block.props.language) && (
                <SelectItem value={block.props.language}>{block.props.language}</SelectItem>
              )}
              {Object.entries(noteCodeLanguages).map(([language, label]) => (
                <SelectItem key={language} value={language}>
                  {language === "text" ? t("notes.code.plainText") : label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {collapsed && (
            <button
              type="button"
              title={t("notes.code.clickExpand")}
              className="rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground/80 tabular-nums transition-colors hover:bg-accent hover:text-foreground"
              onClick={() => updateCollapsed(false)}
            >
              {lineCount > 0
                ? t("notes.code.lineCount", { count: lineCount })
                : t("notes.code.empty")}
            </button>
          )}
        </div>
        <TooltipProvider>
          <div className="flex shrink-0 items-center gap-1">
            {!collapsed && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className={
                      wrap
                        ? "bg-accent text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }
                    aria-label={t("notes.code.wrapAria")}
                    aria-pressed={wrap}
                    onClick={() => setWrap(!wrap)}
                  >
                    <WrapText className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="whitespace-nowrap">
                  {wrap ? t("notes.code.wrapOff") : t("notes.code.wrapOn")}
                </TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={copied ? t("common.copied") : t("notes.code.copy")}
                  onClick={() => void copyCode()}
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent className="whitespace-nowrap">
                {copied ? t("common.copied") : t("notes.code.copy")}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={collapsed ? t("notes.code.expand") : t("notes.code.collapse")}
                  aria-expanded={!collapsed}
                  onClick={() => updateCollapsed(!collapsed)}
                >
                  {collapsed ? (
                    <ChevronsUpDown className="size-3.5" />
                  ) : (
                    <ChevronsDownUp className="size-3.5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent className="whitespace-nowrap">
                {collapsed ? t("notes.code.expand") : t("notes.code.collapse")}
              </TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      </div>
      <pre>
        <code ref={contentRef} />
      </pre>
    </div>
  );
}

const reactCodeBlock = createReactBlockSpec(
  officialCodeBlock.config,
  {
    meta: officialCodeBlock.implementation.meta,
    parse: officialCodeBlock.implementation.parse,
    render: NoteCodeBlock,
  },
  officialCodeBlock.extensions,
)();

export const noteCodeBlock = {
  ...reactCodeBlock,
  implementation: {
    ...reactCodeBlock.implementation,
    toExternalHTML: officialCodeBlock.implementation.toExternalHTML,
  },
};
