import { CheckCircle2, Circle, CircleDot, CircleMinus, XCircle } from "lucide-react";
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

/** 进行中步骤的 2×2 四点图标，替代转圈样式，视觉更克制安静。 */
function ActiveStepDots({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="currentColor"
      className={cn("mt-0.5 size-4 shrink-0 text-foreground", className)}
    >
      <circle cx="5.5" cy="5.5" r="1.6" />
      <circle cx="10.5" cy="5.5" r="1.6" className="opacity-35" />
      <circle cx="5.5" cy="10.5" r="1.6" className="opacity-70" />
      <circle cx="10.5" cy="10.5" r="1.6" className="opacity-50" />
    </svg>
  );
}

function StepIcon({ status, isRunning }: { status: CodingPlanStep["status"]; isRunning: boolean }) {
  switch (status) {
    case "completed":
      return (
        <CheckCircle2
          aria-hidden="true"
          strokeWidth={1.75}
          className="mt-0.5 size-4 shrink-0 text-muted-foreground/85"
        />
      );
    case "in_progress":
      return isRunning ? (
        <ActiveStepDots className="animate-pulse motion-reduce:animate-none" />
      ) : (
        <CircleDot
          aria-hidden="true"
          strokeWidth={1.75}
          className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
        />
      );
    case "skipped":
      return (
        <CircleMinus
          aria-hidden="true"
          strokeWidth={1.75}
          className="mt-0.5 size-4 shrink-0 text-muted-foreground/60"
        />
      );
    case "failed":
      return (
        <XCircle
          aria-hidden="true"
          strokeWidth={1.75}
          className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400"
        />
      );
    default:
      return (
        <Circle
          aria-hidden="true"
          strokeWidth={1.75}
          className="mt-0.5 size-4 shrink-0 text-muted-foreground/50"
        />
      );
  }
}

/**
 * 任务队列卡片：极简细边框容器，不显示冗余标题栏与进度条，
 * 运行中置顶展示，结束后收起并可通过「○ 3/3 steps」胶囊随时重新展开。
 */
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

  return (
    <section
      aria-label={t("coding.plan.title")}
      data-slot="coding-plan-card"
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-background px-3.5 py-2.5 text-foreground",
        className,
      )}
    >
      <div data-selectable>
        {plan.explanation && (
          <p className="mb-2 text-xs leading-relaxed text-muted-foreground">{plan.explanation}</p>
        )}
        <ol aria-label={t("coding.plan.stepsAria")} className="flex flex-col gap-2 text-[13.5px]">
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
                className="flex items-start gap-2.5 leading-snug"
              >
                <StepIcon status={step.status} isRunning={isRunning} />
                <span className="sr-only">
                  {t("coding.plan.srStatus", { status: statusLabel })}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 break-words",
                    isDone && "text-muted-foreground",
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

/** 轮次完成后的任务队列切换胶囊（`○ 3/3 steps`），与左侧执行过程折叠按钮完全独立。 */
export function CodingPlanStepToggle({
  plan,
  expanded,
  onToggle,
}: {
  plan: CodingPlan;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useT();
  const summary = summarizePlan(plan);
  if (summary.total === 0) return null;

  return (
    <button
      type="button"
      data-slot="coding-plan-toggle"
      aria-expanded={expanded}
      aria-label={t("coding.plan.toggleAria", { done: summary.completed, total: summary.total })}
      onClick={onToggle}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-0.5 text-[13px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        expanded
          ? "bg-accent font-medium text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <Circle aria-hidden="true" strokeWidth={2.2} className="size-3.5 shrink-0" />
      <span className="tabular-nums">
        {t("coding.plan.stepsProgress", { done: summary.completed, total: summary.total })}
      </span>
    </button>
  );
}
