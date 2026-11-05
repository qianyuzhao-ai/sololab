import type { AgentColor } from "@sololab/protocol";
import { useState } from "react";
import { AgentAvatar } from "./agent-avatar.tsx";
import { ChevronDownIcon, ChevronRightIcon } from "./icons.tsx";

export interface RelayNoteProps {
  /** 对方 agent */
  agentName: string;
  agentColor: AgentColor;
  /** from：别的 agent 发来的；to：当前 agent 发出去的。 */
  direction: "from" | "to";
  /** 点开以后看到的标题，比如「完成了任务」。 */
  title: string;
  /** 点开以后看到的完整内容。 */
  body: string;
  /** body 是出错说明，用红字。 */
  failed?: boolean;
  /** 一开始就展开。 */
  defaultOpen?: boolean;
}

/**
 * agent 之间转消息时，对话流里居中的一行小字（Figma：Components / Relay Note）。
 * 「消息来自 研究员」，点一下展开完整内容（比如任务结果）。
 */
export function RelayNote({
  agentName,
  agentColor,
  direction,
  title,
  body,
  failed,
  defaultOpen = false,
}: RelayNoteProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-full px-2 py-1 text-sm text-muted-foreground hover:bg-muted"
      >
        {direction === "from" ? "消息来自" : "已发消息给"}
        <AgentAvatar color={agentColor} size="s" />
        <span>{agentName}</span>
        {open ? (
          <ChevronDownIcon width={14} height={14} />
        ) : (
          <ChevronRightIcon width={14} height={14} />
        )}
      </button>
      {open && (
        <div className="flex w-full max-w-[520px] flex-col gap-1 rounded-md bg-muted px-4 py-3">
          <span className="text-xs text-muted-foreground">{title}</span>
          <p
            className={`m-0 whitespace-pre-wrap break-words text-sm ${
              failed ? "text-status-failed" : "text-foreground"
            }`}
          >
            {body}
          </p>
        </div>
      )}
    </div>
  );
}
