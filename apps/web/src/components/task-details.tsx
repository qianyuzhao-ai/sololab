import type { TaskView } from "@sololab/protocol";
import type { ReactNode } from "react";
import { TASK_STATUS } from "../lib/user-events.ts";
import { Markdown } from "./markdown.tsx";
import { StatusChip } from "./status-chip.tsx";

export interface TaskDetailsProps {
  task: TaskView;
  fromName: string;
  toName: string;
  usage?: ReactNode;
}

export function TaskDetails({ task, fromName, toName, usage }: TaskDetailsProps) {
  const status = TASK_STATUS[task.status];
  return (
    <section
      aria-label="任务详情"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-body font-semibold">任务详情</h2>
        <StatusChip tone={status.tone}>{status.label}</StatusChip>
      </div>
      <p className="m-0 text-footnote text-fg-muted">
        {fromName} → {toName}
      </p>
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-footnote font-semibold">任务要求</h3>
        <Markdown text={task.brief} />
      </div>
      {task.expectedOutput && (
        <div className="flex flex-col gap-2">
          <h3 className="m-0 text-footnote font-semibold">期望产出</h3>
          <Markdown text={task.expectedOutput} />
        </div>
      )}
      {task.status === "needs_input" && task.question && (
        <div role="status" className="flex flex-col gap-2">
          <h3 className="m-0 text-footnote font-semibold">等待回答</h3>
          <Markdown text={task.question} />
          <p className="m-0 text-footnote text-fg-muted">
            回到主 agent 的对话回答，由它转交给工作 agent。
          </p>
        </div>
      )}
      {task.status === "failed" && task.error && (
        <p
          role="alert"
          className="m-0 whitespace-pre-wrap break-words text-footnote text-status-failed"
        >
          失败原因：{task.error}
        </p>
      )}
      {task.status === "cancelled" && (
        <p className="m-0 text-footnote text-fg-muted">任务已取消，下面保留已生成的内容。</p>
      )}
      {task.status === "done" && task.result && (
        <details>
          <summary className="cursor-pointer rounded-sm text-footnote text-accent focus-visible:outline-2 focus-visible:outline-accent">
            查看最终结果
          </summary>
          <div className="pt-3">
            <Markdown text={task.result} />
          </div>
        </details>
      )}
      {usage}
      <p className="m-0 text-caption text-fg-muted">
        执行过程只读。下方输入框用于与 {toName} 单独聊天。
      </p>
    </section>
  );
}
