import type { ChatMessage, TokenUsage } from "@sololab/protocol";
import { taskUsage, USAGE_FIELDS } from "../lib/task-usage.ts";

const LABELS: Record<keyof TokenUsage, string> = {
  inputTokens: "输入",
  outputTokens: "输出",
  totalTokens: "总计",
};

export function TaskUsage({
  messages,
  taskId,
  synced,
}: {
  messages: ChatMessage[];
  taskId: string;
  synced: boolean;
}) {
  const { counts, pending } = taskUsage(messages, taskId);
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3" aria-label="任务用量">
      <h3 className="m-0 text-sm font-semibold">用量 · token</h3>
      {!synced ? (
        <p className="m-0 text-xs text-muted-foreground">正在读取用量…</p>
      ) : (
        <>
          <dl className="m-0 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {USAGE_FIELDS.map((key) => (
              <div key={key}>
                <dt className="text-muted-foreground">{LABELS[key]}</dt>
                <dd className="m-0 tabular-nums">
                  {counts[key].value === null
                    ? "未提供"
                    : `${counts[key].value.toLocaleString("zh-CN")}${counts[key].partial ? "（部分）" : ""}`}
                </dd>
              </div>
            ))}
          </dl>
          {pending && (
            <p className="m-0 text-xs text-muted-foreground">
              正在生成，本轮用量将在回复结束后更新。
            </p>
          )}
          {USAGE_FIELDS.some((key) => counts[key].partial) && (
            <p className="m-0 text-xs text-muted-foreground">
              部分回复未返回用量，统计可能不完整。
            </p>
          )}
        </>
      )}
    </section>
  );
}
