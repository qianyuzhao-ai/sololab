import { createCodeBlockSpec, plainContentToString } from "@blocknote/core";
import { createReactBlockSpec, type ReactCustomBlockRenderProps } from "@blocknote/react";
import { Check, Copy, WrapText } from "lucide-react";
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
import { noteCodeLanguages } from "./note-code-languages.ts";

const officialCodeBlock = createCodeBlockSpec();

function NoteCodeBlock({
  block,
  editor,
  contentRef,
}: ReactCustomBlockRenderProps<typeof officialCodeBlock.config>) {
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const resetCopied = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resetCopied.current), []);

  const copyCode = async () => {
    try {
      const current = editor.getBlock(block.id);
      if (!current) return;
      await navigator.clipboard.writeText(plainContentToString(current.content));
      setCopied(true);
      clearTimeout(resetCopied.current);
      resetCopied.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("复制失败，请重试。");
    }
  };

  return (
    <div className="note-code-block" data-wrap={wrap}>
      <div
        className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5"
        contentEditable={false}
      >
        <Select
          value={block.props.language}
          disabled={!editor.isEditable}
          onValueChange={(language) => editor.updateBlock(block, { props: { language } })}
        >
          <SelectTrigger
            size="sm"
            className="h-7 max-w-48 border-0 bg-transparent px-1.5 text-xs text-muted-foreground shadow-none hover:text-foreground"
            aria-label="代码语言"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {!Object.hasOwn(noteCodeLanguages, block.props.language) && (
              <SelectItem value={block.props.language}>{block.props.language}</SelectItem>
            )}
            {Object.entries(noteCodeLanguages).map(([language, label]) => (
              <SelectItem key={language} value={language}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <TooltipProvider>
          <div className="flex shrink-0 items-center gap-1">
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
                  aria-label="自动换行"
                  aria-pressed={wrap}
                  onClick={() => setWrap(!wrap)}
                >
                  <WrapText className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent className="whitespace-nowrap">
                {wrap ? "关闭自动换行" : "开启自动换行"}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={copied ? "已复制" : "复制代码"}
                  onClick={() => void copyCode()}
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent className="whitespace-nowrap">
                {copied ? "已复制" : "复制代码"}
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
