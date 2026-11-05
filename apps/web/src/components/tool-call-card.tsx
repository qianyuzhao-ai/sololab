import type { ToolPart } from "@sololab/protocol";
import { useState } from "react";
import { formatDuration, formatValue, toolLabel, toolSummary } from "../lib/tool-labels.ts";
import { ChevronDownIcon, ChevronRightIcon, ToolIcon } from "./icons.tsx";

const stateClass: Record<ToolPart["state"], string> = {
  running: "text-status-running",
  done: "text-muted-foreground",
  error: "text-status-failed",
};

export interface ToolCallCardProps {
  part: ToolPart;
  /** 一开始就展开（story 里用）。 */
  defaultOpen?: boolean;
}

/**
 * agent 调用工具时的一行（Figma：Components / Tool Call）。
 * 默认折叠：工具名、摘要、右边是「调用中…」/ 耗时 / 「出错」。点开看参数和结果（或错误）。
 * 没有气泡，只有细描边，比消息弱一级。
 */
export function ToolCallCard({ part, defaultOpen = false }: ToolCallCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const summary = toolSummary(part.input);
  const status =
    part.state === "running"
      ? "调用中…"
      : part.state === "error"
        ? "出错"
        : part.durationMs !== undefined
          ? formatDuration(part.durationMs)
          : "";

  return (
    <div className="w-full max-w-[440px] rounded-md border border-border px-3 py-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 text-left"
      >
        <ToolIcon width={16} height={16} className={`shrink-0 ${stateClass[part.state]}`} />
        <span className="min-w-0 flex-1 truncate text-sm text-foreground">
          {part.displayName ?? toolLabel(part.toolName)}
          {summary && ` · ${summary}`}
        </span>
        {status && (
          <span
            className={`shrink-0 text-xs ${stateClass[part.state]} ${
              part.state === "running" ? "animate-pulse" : ""
            }`}
          >
            {status}
          </span>
        )}
        {open ? (
          <ChevronDownIcon width={16} height={16} className="shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRightIcon width={16} height={16} className="shrink-0 text-muted-foreground" />
        )}
      </button>

      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <Section title="参数" body={formatValue(part.input)} />
          {part.state === "done" && <Section title="结果" body={formatValue(part.output)} />}
          {part.state === "error" && <Section title="错误" body={part.error ?? "出错了"} failed />}
        </div>
      )}
    </div>
  );
}

function Section({ title, body, failed }: { title: string; body: string; failed?: boolean }) {
  return (
    <div className="flex flex-col gap-1 rounded-sm bg-accent px-2.5 py-2">
      <span className="text-xs text-muted-foreground">{title}</span>
      <pre
        className={`m-0 max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono text-sm ${
          failed ? "text-status-failed" : "text-foreground"
        }`}
      >
        {body}
      </pre>
    </div>
  );
}
