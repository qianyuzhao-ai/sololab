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
import { t, useT } from "../../lib/i18n/index.ts";
import { formatDuration } from "../../lib/tool-labels.ts";
import { cn } from "../../lib/utils.ts";

function formatLiveElapsed(ms: number): string {
  const seconds = Math.max(1, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return t("coding.tool.durationMinSec", {
    minutes: Math.floor(seconds / 60),
    seconds: seconds % 60,
  });
}

function statusText(status: CodingSubagentStatus): string {
  switch (status) {
    case "launching":
      return t("coding.subagent.status.launching");
    case "running":
      return t("coding.subagent.status.running");
    case "waiting":
      return t("coding.subagent.status.waiting");
    case "completed":
      return t("coding.subagent.status.completed");
    case "failed":
      return t("coding.subagent.status.failed");
    case "cancelled":
      return t("coding.subagent.status.cancelled");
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
  const { t } = useT();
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
      title={copied ? t("coding.timeline.copied") : label}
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

function trimTrailingSlashes(raw: string): string {
  return raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
}

function compactHomePath(raw: string): string {
  return raw.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

function SubagentRow({
  subagent,
  liveNowMs,
  onCancelSubagent,
  baseDir,
}: {
  subagent: CodingSubagent;
  liveNowMs: number;
  onCancelSubagent?: (sessionId: string) => Promise<void> | void;
  baseDir?: string;
}) {
  const { t } = useT();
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
    if (subagent.status === "launching") return t("coding.subagent.status.launching");
    if (isWaiting) return t("coding.subagent.status.waiting");
    if (isFailed) return t("coding.subagent.status.failed");
    if (isCancelled) return t("coding.subagent.status.cancelled");
    if (isActive) return elapsedLabel ?? t("coding.subagent.status.running");
    return elapsedLabel;
  })();

  const canCancel = Boolean(
    isActive && subagent.sessionId && subagent.childActivity?.canCancel && onCancelSubagent,
  );
  const activeActivityLabel = subagent.childActivity?.activeLabel ?? subagent.stateDetail;
  const normalizedBaseDir = baseDir ? trimTrailingSlashes(baseDir.trim()) : "";
  const displayWorkspacePaths = (subagent.workspacePaths ?? []).filter((p) => {
    const cleaned = trimTrailingSlashes(p.trim());
    if (!cleaned) return false;
    // 显式指定了隔离工作区（如 branch / share）时始终展示路径；默认 inherit 时仅展示与当前项目不同的路径。
    return Boolean(subagent.workspace) || cleaned !== normalizedBaseDir;
  });
  const showStateDetailBlock = Boolean(
    subagent.stateDetail &&
      subagent.stateDetail !== subagent.error &&
      subagent.stateDetail !== subagent.childActivity?.activeLabel,
  );
  const hasDetail = Boolean(
    subagent.prompt ||
      subagent.output ||
      subagent.error ||
      subagent.launchNote ||
      showStateDetailBlock ||
      displayWorkspacePaths.length > 0 ||
      subagent.transcriptPath ||
      subagent.followUps.length > 0 ||
      (subagent.childActivity && subagent.childActivity.recentSteps.length > 0) ||
      isActive,
  );

  const workspaceTooltip = subagent.workspace
    ? displayWorkspacePaths.length > 0
      ? `${t("coding.subagent.meta.workspace", { value: subagent.workspace })} (${displayWorkspacePaths.join(", ")})`
      : t("coding.subagent.meta.workspace", { value: subagent.workspace })
    : undefined;

  const rowSummary = (
    <>
      <SubagentStatusIcon status={subagent.status} />
      <span className="sr-only">
        {t("coding.subagent.srStatus", { status: statusText(subagent.status) })}
      </span>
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
        <MetaPill title={t("coding.subagent.meta.type", { value: subagent.typeName })}>
          {subagent.typeName}
        </MetaPill>
      )}
      {subagent.model && (
        <MetaPill title={t("coding.subagent.meta.model", { value: subagent.model })}>
          {subagent.model}
        </MetaPill>
      )}
      {subagent.workspace && <MetaPill title={workspaceTooltip}>{subagent.workspace}</MetaPill>}
      {(isActive || isWaiting) && activeActivityLabel && (
        <span
          className="hidden min-w-0 truncate text-xs text-muted-foreground sm:inline"
          title={activeActivityLabel}
        >
          · {activeActivityLabel}
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {!isActive &&
          !isWaiting &&
          subagent.childActivity &&
          subagent.childActivity.stepCount > 0 && (
            <span className="hidden text-xs text-muted-foreground/80 sm:inline">
              {t("coding.subagent.meta.steps", { count: subagent.childActivity.stepCount })}
              {rightStatusLabel ? " ·" : ""}
            </span>
          )}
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
              aria-label={t("coding.subagent.stopAria", { role: subagent.role })}
              title={t("coding.subagent.stopTitle")}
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
            {(displayWorkspacePaths.length > 0 ||
              subagent.transcriptPath ||
              showStateDetailBlock) && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-xs">
                {showStateDetailBlock && subagent.stateDetail && (
                  <div className="flex items-baseline gap-2">
                    <span className="shrink-0 font-medium text-muted-foreground">
                      {t("coding.subagent.stateDetailHeading")}
                    </span>
                    <span className="min-w-0 break-words font-mono text-foreground/90">
                      {subagent.stateDetail}
                    </span>
                  </div>
                )}
                {displayWorkspacePaths.map((wsPath) => (
                  <div key={wsPath} className="flex items-center gap-2">
                    <span className="shrink-0 font-medium text-muted-foreground">
                      {t("coding.subagent.workspacePathHeading")}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-foreground/85"
                      title={wsPath}
                    >
                      {compactHomePath(wsPath)}
                    </span>
                    <CopyTextButton text={wsPath} label={t("coding.subagent.copyWorkspacePath")} />
                  </div>
                ))}
                {subagent.transcriptPath && (
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 font-medium text-muted-foreground">
                      {t("coding.subagent.transcriptHeading")}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-muted-foreground"
                      title={subagent.transcriptPath}
                    >
                      {compactHomePath(subagent.transcriptPath)}
                    </span>
                    <CopyTextButton
                      text={subagent.transcriptPath}
                      label={t("coding.subagent.copyTranscriptPath")}
                    />
                  </div>
                )}
              </div>
            )}

            {subagent.prompt && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span className="font-medium">{t("coding.subagent.promptHeading")}</span>
                  <CopyTextButton text={subagent.prompt} label={t("coding.subagent.copyPrompt")} />
                </div>
                <div className="max-h-60 overflow-auto rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-sm text-foreground/90">
                  <Markdown text={subagent.prompt} baseDir={baseDir} />
                </div>
              </div>
            )}

            {subagent.childActivity && subagent.childActivity.recentSteps.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="font-medium text-muted-foreground">
                  {t("coding.subagent.stepsHeading", {
                    count: subagent.childActivity.stepCount,
                  })}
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
                <span className="font-medium text-muted-foreground">
                  {t("coding.subagent.followUpsHeading")}
                </span>
                <ul className="flex flex-col gap-1.5">
                  {subagent.followUps.map((msg) => (
                    <li
                      key={msg.id}
                      className="rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-sm text-foreground/90"
                    >
                      <Markdown text={msg.text} baseDir={baseDir} />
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
                  <span className="font-medium">{t("coding.subagent.outputHeading")}</span>
                  <CopyTextButton text={subagent.output} label={t("coding.subagent.copyOutput")} />
                </div>
                <div className="max-h-72 overflow-auto rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-sm text-foreground/90">
                  <Markdown text={subagent.output} baseDir={baseDir} />
                </div>
              </div>
            )}

            {!subagent.output && !subagent.error && isActive && (
              <p className="text-xs text-muted-foreground">{t("coding.subagent.runningHint")}</p>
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
  baseDir,
  className,
}: {
  subagents: readonly CodingSubagent[];
  onCancelSubagent?: (sessionId: string) => Promise<void> | void;
  baseDir?: string;
  className?: string;
}) {
  const { t } = useT();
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
    if (summary.running > 1) {
      return t("coding.subagent.header.runningMulti", { count: summary.running });
    }
    if (summary.running === 1) return t("coding.subagent.status.running");
    if (summary.waiting > 0) return t("coding.subagent.status.waiting");
    if (summary.allDone) {
      return summary.total > 1
        ? t("coding.subagent.header.allDone")
        : t("coding.subagent.status.completed");
    }
    if (summary.failed > 0) {
      return t("coding.subagent.header.failedCount", { count: summary.failed });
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
      aria-label={t("coding.subagent.cardTitle")}
      data-slot="coding-subagents-card"
      className={cn(
        "overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 text-foreground",
        className,
      )}
    >
      <div className="flex items-center gap-2 px-3.5 py-2 text-xs">
        {headerIcon}
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium text-foreground">{t("coding.subagent.cardTitle")}</span>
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
          <span className="shrink-0 text-muted-foreground/80">
            {t("coding.subagent.cancelledCount", { count: summary.cancelled })}
          </span>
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

      <ol aria-label={t("coding.subagent.listAria")} className="divide-y divide-border/60">
        {subagents.map((subagent) => (
          <SubagentRow
            key={subagent.id}
            subagent={subagent}
            liveNowMs={liveNowMs}
            onCancelSubagent={onCancelSubagent}
            baseDir={baseDir}
          />
        ))}
      </ol>
    </section>
  );
}
