import type { TaskView } from "@sololab/protocol";
import type { ReactNode } from "react";
import { TASK_STATUS } from "../lib/user-events.ts";
import { Markdown } from "./markdown.tsx";
import { StatusChip } from "./status-chip.tsx";
import { Button } from "./ui/button.tsx";
import { Card } from "./ui/card.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible.tsx";

export interface TaskDetailsProps {
  task: TaskView;
  fromName: string;
  toName: string;
  usage?: ReactNode;
}

export function TaskDetails({ task, fromName, toName, usage }: TaskDetailsProps) {
  const status = TASK_STATUS[task.status];
  return (
    <Card
      role="region"
      data-selectable
      aria-label="任务详情"
      className="gap-4 rounded-lg border border-border bg-muted p-4 ring-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-base font-semibold">任务详情</h2>
        <StatusChip tone={status.tone}>{status.label}</StatusChip>
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        {fromName} → {toName}
      </p>
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold">任务要求</h3>
        <Markdown text={task.brief} />
      </div>
      {task.expectedOutput && (
        <div className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold">期望产出</h3>
          <Markdown text={task.expectedOutput} />
        </div>
      )}
      {task.status === "needs_input" && task.question && (
        <div role="status" className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold">等待回答</h3>
          <Markdown text={task.question} />
          <p className="m-0 text-sm text-muted-foreground">
            回到主 agent 的对话回答，由它转交给工作 agent。
          </p>
        </div>
      )}
      {task.status === "failed" && task.error && (
        <p role="alert" className="m-0 whitespace-pre-wrap break-words text-sm text-status-failed">
          失败原因：{task.error}
        </p>
      )}
      {task.status === "cancelled" && (
        <p className="m-0 text-sm text-muted-foreground">任务已取消，下面保留已生成的内容。</p>
      )}
      {task.status === "done" && task.result && (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="link" className="h-auto p-0">
              查看最终结果
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3">
            <Markdown text={task.result} />
          </CollapsibleContent>
        </Collapsible>
      )}
      {usage}
      <p className="m-0 text-xs text-muted-foreground">
        执行过程只读。下方输入框用于与 {toName} 单独聊天。
      </p>
    </Card>
  );
}
