import type { AgentColor, TaskStatus } from "@sololab/protocol";
import type { ReactNode } from "react";
import { TASK_STATUS } from "../lib/user-events.ts";
import { AgentAvatar } from "./agent-avatar.tsx";
import { StatusChip } from "./status-chip.tsx";
import { Card } from "./ui/card.tsx";

export interface TaskCardProps {
  agentName: string;
  agentColor: AgentColor;
  /** 任务内容（brief）。太长截到两行。 */
  title: string;
  status: TaskStatus | "loading" | "unavailable";
  /** 下面一行说明：完成时的结果预览、等待回答时的问题、失败的原因。 */
  detail?: string | null;
  action?: ReactNode;
}

/**
 * 主 agent 委派任务时插在对话流里的卡片（Figma：Components / Task Card）。
 * 交给谁、任务标题、状态；下面一行说明。状态跟着 user.task 实时变。
 */
export function TaskCard({ agentName, agentColor, title, status, detail, action }: TaskCardProps) {
  const s =
    status === "loading" || status === "unavailable"
      ? { tone: "neutral" as const, label: status === "loading" ? "读取中" : "状态不可用" }
      : TASK_STATUS[status];
  return (
    <Card
      data-selectable
      className="w-full max-w-110 gap-2.5 rounded-lg border border-border bg-muted px-4 pt-3.5 pb-3 ring-0"
    >
      <div className="flex items-center gap-2">
        <AgentAvatar color={agentColor} size="s" />
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          交给 {agentName}
        </span>
        <StatusChip tone={s.tone}>{s.label}</StatusChip>
      </div>
      <p className="m-0 line-clamp-2 text-base text-foreground">{title}</p>
      {detail && (
        <p
          className={`m-0 line-clamp-2 text-sm ${
            status === "failed" ? "text-status-failed" : "text-muted-foreground"
          }`}
        >
          {status === "needs_input" ? `问：${detail}` : detail}
        </p>
      )}
      {action && <div className="text-sm">{action}</div>}
    </Card>
  );
}
