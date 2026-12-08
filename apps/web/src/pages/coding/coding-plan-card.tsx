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
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";

function stepStatusLabelKey(status: CodingPlanStep["status"], isRunning: boolean): MessageKey {
  switch (status) {
    case "completed":
      return "coding.plan.status.completed";
    case "in_progress":
      return isRunning ? "coding.plan.status.inProgress" : "coding.plan.status.interrupted";
    case "skipped":
      return "coding.plan.status.skipped";
    case "failed":
      return "coding.plan.status.failed";
    default:
      return "coding.plan.status.pending";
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
  const { t } = useT();
  const summary = summarizePlan(plan);
  if (summary.total === 0) return null;

  const progressPercent = Math.round(((summary.completed + summary.skipped) / summary.total) * 100);

  const headerStatusText = (() => {
    if (summary.allDone) return t("coding.plan.status.completed");
    if (summary.failed > 0 && (!isRunning || summary.inProgress === 0)) {
      return t("coding.plan.header.failedCount", { count: summary.failed });
    }
    if (!isRunning && (summary.pending > 0 || summary.inProgress > 0)) {
      return t("coding.plan.header.incomplete");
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
      aria-label={t("coding.plan.title")}
      data-slot="coding-plan-card"
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card text-card-foreground",
        className,
      )}
    >
      <div className="flex items-center gap-2 px-3.5 py-2 text-xs">
        {headerIcon}
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium text-foreground">{t("coding.plan.title")}</span>
          {headerStatusText && <span className="text-muted-foreground"> · {headerStatusText}</span>}
        </span>
        {summary.skipped > 0 && (
          <span className="shrink-0 text-muted-foreground/80">
            {t("coding.plan.header.skippedCount", { count: summary.skipped })}
          </span>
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
        <ol aria-label={t("coding.plan.stepsAria")} className="flex flex-col gap-2 text-sm">
          {plan.steps.map((step, index) => {
            const isDone = step.status === "completed";
            const isSkipped = step.status === "skipped";
            const isFailed = step.status === "failed";
            const isInterrupted = step.status === "in_progress" && !isRunning;
            const displayTitle =
              step.status === "in_progress" && isRunning && step.activeTitle
                ? step.activeTitle
                : step.title;
            const statusLabel = t(stepStatusLabelKey(step.status, isRunning));
            const visibleBadge = isSkipped
              ? t("coding.plan.status.skipped")
              : isFailed
                ? t("coding.plan.status.failed")
                : isInterrupted
                  ? t("coding.plan.status.interrupted")
                  : undefined;

            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: 计划步骤按模型下发顺序展示，无独立稳定 ID。
                key={`${index}:${step.title}`}
                className="flex items-start gap-2 leading-snug"
              >
                <StepIcon status={step.status} isRunning={isRunning} />
                <span className="sr-only">
                  {t("coding.plan.srStatus", { status: statusLabel })}
                </span>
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
