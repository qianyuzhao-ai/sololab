import type { ReactNode } from "react";

/**
 * 状态的语气。每种对应 token 里的一个状态色。
 * - running：进行中（连接中、任务执行中）
 * - waiting：等待（等用户回答、等重连）
 * - done：完成 / 正常
 * - failed：失败 / 需要处理
 * - neutral：没有特别含义（未开始、已取消）
 */
export type StatusTone = "running" | "waiting" | "done" | "failed" | "neutral";

const toneClass: Record<StatusTone, string> = {
  running: "text-status-running",
  waiting: "text-status-waiting",
  done: "text-status-done",
  failed: "text-status-failed",
  neutral: "text-fg-muted",
};

export interface StatusChipProps {
  tone: StatusTone;
  children: ReactNode;
}

/** 状态标签：一个小圆点加一段文字。颜色全部来自 token。 */
export function StatusChip({ tone, children }: StatusChipProps) {
  return (
    <span
      data-tone={tone}
      className={`inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-footnote ${toneClass[tone]}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
