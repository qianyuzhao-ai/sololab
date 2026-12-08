import {
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  CircleMinus,
  Copy,
  LoaderCircle,
  Square,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Markdown } from "../../components/markdown.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  type CodingSubagent,
  type CodingSubagentStatus,
  summarizeSubagents,
} from "../../lib/coding/subagent.ts";
import { formatDuration } from "../../lib/tool-labels.ts";
import { cn } from "../../lib/utils.ts";

function formatLiveElapsed(ms: number): string {
  const seconds = Math.max(1, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
}

function statusText(status: CodingSubagentStatus): string {
  switch (status) {
    case "launching":
      return "启动中";
    case "running":
      return "工作中";
    case "waiting":
      return "等待处理";
    case "completed":
      return "已完成";
    case "failed":
      return "失败";
    case "cancelled":
      return "已停止";
  }
}

function SubagentStatusIcon({ status }: { status: CodingSubagentStatus }) {
  switch (status) {
    case "launching":
    case "running":
      return (
        <LoaderCircle
          aria-hidden="true"
          className="size-4 shrink-0 animate-spin text-foreground motion-reduce:animate-none"
        />
      );
    case "waiting":
      return (
        <CircleDot
          aria-hidden="true"
          className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
        />
      );
    case "completed":
      return (
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-green-600 dark:text-green-400"
        />
      );
    case "failed":
      return (
        <XCircle aria-hidden="true" className="size-4 shrink-0 text-red-600 dark:text-red-400" />
      );
    case "cancelled":
      return (
        <CircleMinus aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/75" />
      );
  }
}

function CopyTextButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={copied ? "已复制" : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          // 剪贴板不可用时静默忽略
        }
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

function MetaPill({ children, title }: { children: string; title?: string }) {
  return (
    <span
      title={title}
      className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground"
    >
      {children}
    </span>
  );
}

function SubagentRow({
  subagent,
  liveNowMs,
  onCancelSubagent,
}: {
  subagent: CodingSubagent;
  liveNowMs: number;
  onCancelSubagent?: (sessionId: string) => Promise<void> | void;
}) {
  const [cancelling, setCancelling] = useState(false);
  const isActive = subagent.status === "launching" || subagent.status === "running";
  const isFailed = subagent.status === "failed";
  const isCancelled = subagent.status === "cancelled";
  const isWaiting = subagent.status === "waiting";

  const elapsedLabel = (() => {
    if (isActive && subagent.startedAtMs != null) {
      return formatLiveElapsed(Math.max(0, liveNowMs - subagent.startedAtMs));
    }
    if (
      !isActive &&
      subagent.startedAtMs != null &&
      subagent.completedAtMs != null &&
      subagent.completedAtMs >= subagent.startedAtMs
    ) {
      return formatDuration(subagent.completedAtMs - subagent.startedAtMs);
    }
    return undefined;
  })();

  const rightStatusLabel = (() => {
    if (subagent.status === "launching") return "启动中";
    if (isWaiting) return "等待处理";
    if (isFailed) return "失败";
    if (isCancelled) return "已停止";
    if (isActive) return elapsedLabel ?? "工作中";
    return elapsedLabel;
  })();

  const canCancel = Boolean(
    isActive && subagent.sessionId && subagent.childActivity?.canCancel && onCancelSubagent,
  );
  const hasDetail = Boolean(
    subagent.prompt ||
      subagent.output ||
      subagent.error ||
      subagent.launchNote ||
      subagent.followUps.length > 0 ||
      (subagent.childActivity && subagent.childActivity.recentSteps.length > 0) ||
      isActive,
  );

  const rowSummary = (
    <>
      <SubagentStatusIcon status={subagent.status} />
      <span className="sr-only">{statusText(subagent.status)}：</span>
      <span
        className={cn(
          "min-w-0 truncate",
          isActive && "font-medium text-foreground",
          isFailed && "text-red-600 dark:text-red-400",
          isCancelled && "text-muted-foreground line-through",
        )}
        title={subagent.role}
      >
        {subagent.role}
      </span>
      {subagent.typeName && (
        <MetaPill title={`类型：${subagent.typeName}`}>{subagent.typeName}</MetaPill>
      )}
      {subagent.model && <MetaPill title={`模型：${subagent.model}`}>{subagent.model}</MetaPill>}
      {subagent.workspace && (
        <MetaPill title={`工作区：${subagent.workspace}`}>{subagent.workspace}</MetaPill>
      )}
      {isActive && subagent.childActivity?.activeLabel && (
        <span
          className="hidden min-w-0 truncate text-xs text-muted-foreground sm:inline"
          title={subagent.childActivity.activeLabel}
        >
          · {subagent.childActivity.activeLabel}
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {rightStatusLabel && (
          <span
            className={cn(
              "font-mono text-xs tabular-nums",
              isFailed
                ? "text-red-600 dark:text-red-400"
                : isWaiting
                  ? "text-amber-600 dark:text-amber-400"
                  : isActive
                    ? "text-foreground/80"
                    : "text-muted-foreground",
            )}
          >
            {rightStatusLabel}
          </span>
        )}
        {hasDetail && (
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/subagent:rotate-90"
          />
        )}
      </span>
    </>
  );

  if (!hasDetail) {
    return <li className="flex min-w-0 items-center gap-2 px-3.5 py-2.5 text-sm">{rowSummary}</li>;
  }

  return (
    <li className="min-w-0">
      <Collapsible>
        <div className="flex min-w-0 items-center">
          <CollapsibleTrigger className="group/subagent flex min-w-0 flex-1 items-center gap-2 px-3.5 py-2.5 text-left text-sm transition-colors outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50">
            {rowSummary}
          </CollapsibleTrigger>
          {canCancel && subagent.sessionId && onCancelSubagent && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={cancelling}
              aria-label={`停止子智能体 ${subagent.role}`}
              title="停止子智能体"
              className="mr-2 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={async () => {
                if (cancelling || !subagent.sessionId) return;
                setCancelling(true);
                try {
                  await onCancelSubagent(subagent.sessionId);
                } finally {
                  setCancelling(false);
                }
              }}
            >
              <Square aria-hidden="true" className="size-3 fill-current" />
            </Button>
          )}
        </div>
        <CollapsibleContent>
          <div
            data-selectable
            className="flex flex-col gap-3 border-t border-border/50 bg-muted/20 px-3.5 py-3 text-xs"
          >
            {subagent.prompt && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span className="font-medium">任务说明</span>
                  <CopyTextButton text={subagent.prompt} label="复制任务说明" />
                </div>
                <div className="max-h-60 overflow-auto rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-sm text-foreground/90">
                  <Markdown text={subagent.prompt} />
                </div>
              </div>
            )}

            {subagent.childActivity && subagent.childActivity.recentSteps.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="font-medium text-muted-foreground">
                  子智能体执行步骤（{subagent.childActivity.stepCount} 步）
                </span>
                <ol className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/80 px-3 py-2 font-mono text-xs text-muted-foreground">
                  {subagent.childActivity.recentSteps.map((step) => (
                    <li key={step.id} className="flex items-center gap-2">
                      {step.status === "in_progress" || step.status === "pending" ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="size-3 shrink-0 animate-spin text-foreground motion-reduce:animate-none"
                        />
                      ) : step.status === "failed" ? (
                        <XCircle
                          aria-hidden="true"
                          className="size-3 shrink-0 text-red-600 dark:text-red-400"
                        />
                      ) : (
                        <CheckCircle2
                          aria-hidden="true"
                          className="size-3 shrink-0 text-green-600 dark:text-green-400"
                        />
                      )}
                      <span className="min-w-0 truncate">{step.title}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {subagent.followUps.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="font-medium text-muted-foreground">后续消息</span>
                <ul className="flex flex-col gap-1.5">
                  {subagent.followUps.map((msg) => (
                    <li
                      key={msg.id}
                      className="rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-sm text-foreground/90"
                    >
                      <Markdown text={msg.text} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {subagent.error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs whitespace-pre-wrap break-words text-destructive">
                {subagent.error}
              </div>
            )}

            {subagent.output && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span className="font-medium">返回结果</span>
                  <CopyTextButton text={subagent.output} label="复制返回结果" />
                </div>
                <div className="max-h-72 overflow-auto rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-sm text-foreground/90">
                  <Markdown text={subagent.output} />
                </div>
              </div>
            )}

            {!subagent.output && !subagent.error && isActive && (
              <p className="text-xs text-muted-foreground">
                子智能体正在执行任务，完成后会向主 Agent 汇报结果…
              </p>
            )}

            {!subagent.output && !subagent.error && !isActive && subagent.launchNote && (
              <p className="whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground">
                {subagent.launchNote}
              </p>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/**
 * 子智能体卡片：常驻展示在对话流中（紧跟执行过程/执行计划下方），
 * 默认紧凑单行展示每个子智能体的角色、类型/模型标签、状态与耗时，点击单条可展开任务说明与结果。
 */
export function CodingSubagentsCard({
  subagents,
  onCancelSubagent,
  className,
}: {
  subagents: readonly CodingSubagent[];
  onCancelSubagent?: (sessionId: string) => Promise<void> | void;
  className?: string;
}) {
  const summary = summarizeSubagents(subagents);
  const hasRunning = summary.running > 0;

  const [liveNowMs, setLiveNowMs] = useState(Date.now);
  useEffect(() => {
    if (!hasRunning) return;
    setLiveNowMs(Date.now());
    const timer = setInterval(() => setLiveNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasRunning]);

  if (summary.total === 0) return null;

  const finishedCount = summary.completed + summary.cancelled;
  const progressPercent = summary.allDone
    ? 100
    : Math.max(hasRunning ? 18 : 0, Math.round((finishedCount / summary.total) * 100));

  const headerStatusText = (() => {
    if (summary.running > 1) return `${summary.running} 个并行工作中`;
    if (summary.running === 1) return "工作中";
    if (summary.waiting > 0) return "等待处理";
    if (summary.allDone) return summary.total > 1 ? "全部完成" : "已完成";
    if (summary.failed > 0) return `${summary.failed} 个失败`;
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
    if (summary.failed > 0 && !hasRunning) {
      return (
        <XCircle aria-hidden="true" className="size-4 shrink-0 text-red-600 dark:text-red-400" />
      );
    }
    return (
      <Bot
        aria-hidden="true"
        className={cn("size-4 shrink-0", hasRunning ? "text-foreground" : "text-muted-foreground")}
      />
    );
  })();

  const progressBarTone = summary.allDone
    ? "bg-green-600 dark:bg-green-400"
    : summary.failed > 0 && !hasRunning
      ? "bg-red-600 dark:bg-red-400"
      : "bg-foreground/70";

  return (
    <section
      aria-label="子智能体"
      data-slot="coding-subagents-card"
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card text-card-foreground",
        className,
      )}
    >
      <div className="flex items-center gap-2 px-3.5 py-2 text-xs">
        {headerIcon}
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium text-foreground">子智能体</span>
          {headerStatusText && (
            <span
              className={cn(
                "text-muted-foreground",
                hasRunning && "shimmer motion-reduce:shimmer-none",
              )}
            >
              {" "}
              · {headerStatusText}
            </span>
          )}
        </span>
        {summary.cancelled > 0 && (
          <span className="shrink-0 text-muted-foreground/80">已停止 {summary.cancelled}</span>
        )}
        {summary.total > 1 && (
          <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
            {summary.completed}/{summary.total}
          </span>
        )}
      </div>

      <div aria-hidden="true" className="h-0.5 w-full bg-muted">
        <div
          className={cn(
            "h-full transition-[width,background-color] duration-300",
            progressBarTone,
            hasRunning && "animate-pulse motion-reduce:animate-none",
          )}
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <ol aria-label="子智能体列表" className="divide-y divide-border/60">
        {subagents.map((subagent) => (
          <SubagentRow
            key={subagent.id}
            subagent={subagent}
            liveNowMs={liveNowMs}
            onCancelSubagent={onCancelSubagent}
          />
        ))}
      </ol>
    </section>
  );
}
