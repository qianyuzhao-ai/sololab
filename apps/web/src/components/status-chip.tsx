import type { ReactNode } from "react";
import { Badge } from "./ui/badge.tsx";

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
  neutral: "text-muted-foreground",
};

export interface StatusChipProps {
  tone: StatusTone;
  children: ReactNode;
}

/** 状态标签：一个小圆点加一段文字。在 shadcn 的 Badge（outline）上搭，颜色全部来自 token 的状态色。 */
export function StatusChip({ tone, children }: StatusChipProps) {
  return (
    <Badge variant="outline" data-tone={tone} className={toneClass[tone]}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </Badge>
  );
}
