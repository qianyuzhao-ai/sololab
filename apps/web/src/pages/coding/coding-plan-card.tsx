import {
  CheckCircle2,
  Circle,
  CircleDot,
  CircleMinus,
  ListTodo,
  LoaderCircle,
  XCircle,
} from "lucide-react";
import { type CodingPlan, type CodingPlanStep, summarizePlan } from "../../lib/coding/plan.ts";
import { cn } from "../../lib/utils.ts";

function stepStatusLabel(status: CodingPlanStep["status"], isRunning: boolean): string {
  switch (status) {
    case "completed":
      return "已完成";
    case "in_progress":
      return isRunning ? "进行中" : "未完成";
    case "skipped":
      return "已跳过";
    case "failed":
      return "失败";
    default:
      return "待执行";
  }
}

function StepIcon({ status, isRunning }: { status: CodingPlanStep["status"]; isRunning: boolean }) {
  switch (status) {
    case "completed":
      return (
        <CheckCircle2
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-green-600 dark:text-green-400"
        />
      );
    case "in_progress":
      return isRunning ? (
        <LoaderCircle
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 animate-spin text-foreground motion-reduce:animate-none"
        />
      ) : (
        <CircleDot
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
        />
      );
    case "skipped":
      return (
        <CircleMinus
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-muted-foreground/75"
        />
      );
    case "failed":
      return (
        <XCircle
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400"
        />
      );
    default:
      return (
        <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground/70" />
      );
  }
}

export function CodingPlanCard({
  plan,
  isRunning = false,
  className,
}: {
  plan: CodingPlan;
  isRunning?: boolean;
  className?: string;
}) {
  const summary = summarizePlan(plan);
  if (summary.total === 0) return null;

  const progressPercent = Math.round(((summary.completed + summary.skipped) / summary.total) * 100);

  const headerStatusText = (() => {
    if (summary.allDone) return "已完成";
    if (summary.failed > 0 && (!isRunning || summary.inProgress === 0)) {
      return `${summary.failed} 项失败`;
    }
    if (!isRunning && (summary.pending > 0 || summary.inProgress > 0)) {
      return "未全部完成";
    }
    return undefined;
  })();

  const headerIcon = (() => {
    if (summary.allDone) {
      return (
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-green-600 dark:text-green-400"
        />
      );
    }
    if (summary.failed > 0 && (!isRunning || summary.inProgress === 0)) {
      return (
        <XCircle aria-hidden="true" className="size-4 shrink-0 text-red-600 dark:text-red-400" />
      );
    }
    return <ListTodo aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />;
  })();

  const progressBarTone = summary.allDone
    ? "bg-green-600 dark:bg-green-400"
    : summary.failed > 0
      ? "bg-red-600 dark:bg-red-400"
      : "bg-foreground/70";

  return (
    <section
      aria-label="执行计划"
      data-slot="coding-plan-card"
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card text-card-foreground",
        className,
      )}
    >
      <div className="flex items-center gap-2 px-3.5 py-2 text-xs">
        {headerIcon}
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium text-foreground">执行计划</span>
          {headerStatusText && <span className="text-muted-foreground"> · {headerStatusText}</span>}
        </span>
        {summary.skipped > 0 && (
          <span className="shrink-0 text-muted-foreground/80">跳过 {summary.skipped}</span>
        )}
        <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
          {summary.completed}/{summary.total}
        </span>
      </div>

      <div aria-hidden="true" className="h-0.5 w-full bg-muted">
        <div
          className={cn("h-full transition-[width,background-color] duration-300", progressBarTone)}
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div data-selectable className="px-3.5 py-3">
        {plan.explanation && (
          <p className="mb-2 text-xs leading-relaxed text-muted-foreground">{plan.explanation}</p>
        )}
        <ol aria-label="执行步骤" className="flex flex-col gap-2 text-sm">
          {plan.steps.map((step, index) => {
            const isDone = step.status === "completed";
            const isSkipped = step.status === "skipped";
            const isFailed = step.status === "failed";
            const isInterrupted = step.status === "in_progress" && !isRunning;
            const displayTitle =
              step.status === "in_progress" && isRunning && step.activeTitle
                ? step.activeTitle
                : step.title;
            const statusLabel = stepStatusLabel(step.status, isRunning);
            const visibleBadge = isSkipped
              ? "已跳过"
              : isFailed
                ? "失败"
                : isInterrupted
                  ? "未完成"
                  : undefined;

            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: 计划步骤按模型下发顺序展示，无独立稳定 ID。
                key={`${index}:${step.title}`}
                className="flex items-start gap-2 leading-snug"
              >
                <StepIcon status={step.status} isRunning={isRunning} />
                <span className="sr-only">{statusLabel}：</span>
                <span className="mt-0.5 w-4 shrink-0 text-right font-mono text-xs text-muted-foreground/70 tabular-nums">
                  {index + 1}.
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 break-words",
                    isDone && "text-muted-foreground line-through",
                    isSkipped && "text-muted-foreground/80 line-through",
                    isFailed && "text-red-600 dark:text-red-400",
                    step.status === "in_progress" && isRunning && "font-medium text-foreground",
                  )}
                >
                  {displayTitle}
                </span>
                {visibleBadge && (
                  <span
                    className={cn(
                      "mt-0.5 shrink-0 text-xs",
                      isFailed
                        ? "text-red-600 dark:text-red-400"
                        : isInterrupted
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-muted-foreground",
                    )}
                  >
                    {visibleBadge}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
