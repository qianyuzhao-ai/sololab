import type { AgentMcpStatus, AgentPresetId, ContextBudgetSnapshot } from "@sololab/desktop/api";
import {
  Bot,
  ChevronRight,
  CircleDot,
  Folder,
  Laptop,
  LoaderCircle,
  Puzzle,
  Square,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import {
  findCurrentSelectOption,
  partitionConfigOptions,
} from "../../lib/coding/agent-config-options.ts";
import {
  buildContextWindowBreakdown,
  buildSystemBaselineKey,
  getCachedSystemBaseline,
  setCachedSystemBaseline,
} from "../../lib/coding/context-usage.ts";
import { resolveLocalMcps } from "../../lib/coding/local-mcps.ts";
import type {
  AgentSessionState,
  AgentToolCallItem,
  AgentTurn,
} from "../../lib/coding/session-reducer.ts";
import {
  extractSessionActiveSubagents,
  isSubagentSpawnToolCall,
} from "../../lib/coding/subagent.ts";
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { CodingBranchPicker } from "./coding-branch-picker.tsx";
import { CodingContextPopoverCard } from "./coding-context-popover.tsx";
import { McpMentionIcon } from "./coding-mention-menu.tsx";

/** 把 /Users/名字/xxx 写成 ~/xxx，路径短一点。 */
function shortenHome(path: string) {
  return path.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

function clampPercent(value: number) {
  return Math.round(Math.min(100, Math.max(0, value)));
}

export type ActiveToolEntry = {
  turnId: string;
  /** 属于当前仍在执行中的那一轮时为 true，可直接发 ACP session/cancel 中断。 */
  inActiveTurn: boolean;
  item: AgentToolCallItem;
};

/** 正在运行中或待审批的工具调用（附带它是否属于当前活跃轮次；排除已由子智能体分区展示的派发工具）。 */
export function activeToolEntries(turns: AgentTurn[]): ActiveToolEntry[] {
  return turns.flatMap((turn) =>
    turn.items
      .filter(
        (item): item is AgentToolCallItem =>
          item.type === "toolCall" &&
          (item.status === "in_progress" || item.status === "pending") &&
          !isSubagentSpawnToolCall(item),
      )
      .map((item) => ({
        turnId: turn.id,
        inActiveTurn: turn.status === "inProgress",
        item,
      })),
  );
}

/** 正在运行中或待审批的工具调用。 */
export function activeToolCalls(turns: AgentTurn[]): AgentToolCallItem[] {
  return activeToolEntries(turns).map((entry) => entry.item);
}

/** 通知 Agent 停止某个仍在后台运行的任务时使用的提示词。 */
export function buildStopToolPrompt(item: Pick<AgentToolCallItem, "title" | "toolCallId">): string {
  return `请停止仍在后台运行的任务：「${item.title}」（toolCallId: ${item.toolCallId}）；如果已经结束请忽略。`;
}

/** 从工具调用的 content / rawOutput 提取最后几行预览。 */
function toolCallPreview(item: AgentToolCallItem, lines = 12): string {
  const parts: string[] = [];
  for (const entry of item.content) {
    if (entry.type === "content" && entry.content.type === "text" && entry.content.text) {
      parts.push(entry.content.text);
    }
  }
  if (!parts.length && item.rawOutput !== undefined && item.rawOutput !== null) {
    parts.push(
      typeof item.rawOutput === "string" ? item.rawOutput : JSON.stringify(item.rawOutput, null, 2),
    );
  }
  const text = parts.join("\n").replace(/\s+$/, "");
  if (!text) return "";
  return text.split("\n").slice(-lines).join("\n");
}

/**
 * 会话栏：在对话区和右侧面板之间单独的一栏，可以跟右侧面板同时开。
 * 环境（Agent、项目、分支）、上下文用量、连接器（统一本地 MCP 列表）、正在执行的工具调用。
 */
export function CodingSessionPanel({
  project,
  sessionId,
  presetId,
  sessionState,
  childSessions,
  localMcps,
  agentName,
  onOpenPlugins,
  onOpenContextBudget,
  onOpenGitCommit,
  onOpenWorktreeProject,
  onCancelTurn,
  onCancelSubagent,
  onAskAgentStopTool,
  onDismissTool,
  className,
}: {
  project?: string;
  sessionId?: string;
  presetId?: AgentPresetId;
  sessionState?: AgentSessionState;
  /** 关联子智能体会话状态，用于侧栏同步展示进行中的子智能体。 */
  childSessions?: Readonly<Record<string, AgentSessionState>>;
  localMcps?: readonly AgentMcpStatus[];
  agentName?: string;
  onOpenPlugins?: () => void;
  onOpenContextBudget?: () => void;
  onOpenGitCommit?: () => void;
  onOpenWorktreeProject?: (path: string) => void;
  /** 停止当前活跃轮次中正在执行的工具（发送 ACP session/cancel）。 */
  onCancelTurn?: () => Promise<void> | void;
  /** 停止支持取消的 ACP 原生子智能体会话。 */
  onCancelSubagent?: (subagentSessionId: string) => Promise<void> | void;
  /** 通知 Agent 停止历史轮遗留的后台常驻任务。 */
  onAskAgentStopTool?: (item: AgentToolCallItem) => Promise<void> | void;
  /** 仅在前端把卡住的工具标为已结束并移出列表，不终止后台进程。 */
  onDismissTool?: (toolCallId: string) => void;
  className?: string;
}) {
  const { t } = useT();
  const [branchOpen, setBranchOpen] = useState(false);
  const [branchError, setBranchError] = useState<string>();
  const [contextOpen, setContextOpen] = useState(false);
  const [budgetSnapshot, setBudgetSnapshot] = useState<ContextBudgetSnapshot | null>(null);
  const [budgetLoading, setBudgetLoading] = useState(false);
  const [budgetError, setBudgetError] = useState("");
  const [budgetNonce, setBudgetNonce] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [stoppingId, setStoppingId] = useState<string>();
  const [toolError, setToolError] = useState<string>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换项目时收起分支弹层并清掉错误与上一个项目的规则/MCP 快照。
  useEffect(() => {
    setBranchOpen(false);
    setBranchError(undefined);
    setBudgetSnapshot(null);
    setBudgetError("");
  }, [project]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 展开上下文分区或手动重试时刷新当前项目的规则、技能与 MCP 占用。
  useEffect(() => {
    if (!contextOpen || !isDesktop) return;
    let cancelled = false;
    setBudgetLoading(true);
    setBudgetError("");
    void desktop()
      .contextBudget.snapshot(project)
      .then((next) => {
        if (cancelled) return;
        setBudgetSnapshot(next);
        setBudgetLoading(false);
      })
      .catch((reason) => {
        if (cancelled) return;
        setBudgetLoading(false);
        setBudgetError(
          reason instanceof Error ? reason.message : t("coding.sessionPanel.budgetError"),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [contextOpen, project, budgetNonce]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换会话时清掉工具停止状态和错误提示。
  useEffect(() => {
    setCancelling(false);
    setStoppingId(undefined);
    setToolError(undefined);
  }, [sessionId]);

  const turns = sessionState?.turns ?? [];
  const tasks = useMemo(() => activeToolEntries(turns), [turns]);
  const activeSubagents = useMemo(
    () => extractSessionActiveSubagents(sessionState, childSessions),
    [sessionState, childSessions],
  );
  const usage = sessionState?.usage;
  const { model } = useMemo(
    () =>
      partitionConfigOptions(sessionState?.configOptions ?? [], sessionState?.modes ?? undefined),
    [sessionState?.configOptions, sessionState?.modes],
  );
  const currentModelOption = findCurrentSelectOption(model);
  const baselineKey = buildSystemBaselineKey(presetId, currentModelOption?.value);

  const contextBreakdown = useMemo(
    () =>
      buildContextWindowBreakdown({
        sessionState,
        contextBudget: budgetSnapshot,
        presetId,
        cachedSystemBaseline: getCachedSystemBaseline(baselineKey),
      }),
    [sessionState, budgetSnapshot, presetId, baselineKey],
  );

  useEffect(() => {
    const calibrated = contextBreakdown?.calibratedSystemBaseline;
    if (calibrated !== undefined && (!isDesktop || budgetSnapshot !== null)) {
      setCachedSystemBaseline(baselineKey, calibrated);
    }
  }, [baselineKey, budgetSnapshot, contextBreakdown?.calibratedSystemBaseline]);

  const busy = turns.some((turn) => turn.status === "inProgress");
  const contextPercent =
    usage && usage.size > 0 ? clampPercent((usage.used / usage.size) * 100) : undefined;

  const projectName = project?.split("/").filter(Boolean).at(-1);
  const projectParent = project
    ? shortenHome(project.slice(0, project.lastIndexOf("/")) || "/")
    : "";
  const mcps = useMemo(() => resolveLocalMcps(localMcps), [localMcps]);
  const connectedMcpCount = mcps.filter((item) => item.running).length;

  return (
    <aside
      id="coding-session"
      aria-label={t("coding.sessionPanel.aria")}
      data-selectable
      className={cn("min-h-0 overflow-auto overscroll-contain bg-background px-4", className)}
    >
      <section
        aria-label={t("coding.sessionPanel.envTitle")}
        className="border-b border-border py-3"
      >
        <h3 className="mb-1 text-sm font-medium">{t("coding.sessionPanel.envTitle")}</h3>
        <Row icon={<Laptop />}>
          {agentName
            ? t("coding.sessionPanel.localWithAgent", { agent: agentName })
            : t("coding.sessionPanel.local")}
        </Row>
        <Row icon={<Folder />} title={project}>
          {project ? (
            <>
              {projectName}
              <span className="text-muted-foreground"> · {projectParent}</span>
            </>
          ) : (
            <span className="text-muted-foreground">{t("coding.sessionPanel.noProject")}</span>
          )}
        </Row>
        {isDesktop && project && (
          <CodingBranchPicker
            project={project}
            variant="panel"
            open={branchOpen}
            onOpenChange={setBranchOpen}
            disabled={busy}
            activeTurnRunning={busy}
            onError={setBranchError}
            onOpenGitCommit={onOpenGitCommit}
            onOpenWorktreeProject={onOpenWorktreeProject}
          />
        )}
        {branchError && (
          <p role="alert" className="mt-1 break-words text-xs text-destructive">
            {branchError}
          </p>
        )}
      </section>

      <Expandable
        title={t("coding.sessionPanel.contextTitle")}
        open={contextOpen}
        onOpenChange={setContextOpen}
        summary={
          contextPercent === undefined ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <Meter percent={contextPercent} label={t("coding.sessionPanel.contextUsageAria")} />
          )
        }
      >
        {contextBreakdown ? (
          <div className="pb-3">
            <CodingContextPopoverCard
              key={sessionId ?? "draft"}
              showTitle={false}
              breakdown={contextBreakdown}
              budgetLoading={budgetLoading}
              budgetError={budgetError}
              onRetryBudget={() => setBudgetNonce((n) => n + 1)}
              onOpenContextBudget={onOpenContextBudget}
            />
          </div>
        ) : (
          <Detail>
            {sessionId
              ? t("coding.sessionPanel.contextEmptySession")
              : t("coding.sessionPanel.contextEmptyNoSession")}
          </Detail>
        )}
      </Expandable>

      <Expandable
        title={t("coding.sessionPanel.connectorsTitle")}
        summary={
          <span className="text-muted-foreground">
            {mcps.length === 0
              ? "—"
              : connectedMcpCount > 0
                ? t("coding.sessionPanel.connectorsConnectedCount", { count: connectedMcpCount })
                : t("coding.sessionPanel.connectorsStopped")}
          </span>
        }
      >
        {mcps.length === 0 ? (
          <Detail>{t("coding.sessionPanel.connectorsHint")}</Detail>
        ) : (
          <div className="pb-2">
            <ul>
              {mcps.map((mcp) => (
                <li
                  key={mcp.server}
                  className="flex h-8 min-w-0 items-center gap-3 text-sm"
                  title={mcp.url ? `${mcp.server} · ${mcp.url}` : mcp.server}
                >
                  <McpMentionIcon server={mcp.server} icon={mcp.icon} />
                  <span className="min-w-0 flex-1 truncate">{mcp.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {mcp.source === "external"
                      ? mcp.running
                        ? t("coding.sessionPanel.mcpMounted")
                        : t("coding.sessionPanel.mcpDisabled")
                      : mcp.running
                        ? t("coding.sessionPanel.mcpConnected")
                        : t("coding.sessionPanel.mcpNotStarted")}
                  </span>
                </li>
              ))}
            </ul>
            {onOpenPlugins && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 h-7 w-full gap-1.5 text-xs"
                onClick={onOpenPlugins}
              >
                <Puzzle aria-hidden="true" className="size-3.5" />
                {t("coding.sessionPanel.managePlugins")}
              </Button>
            )}
          </div>
        )}
      </Expandable>

      {activeSubagents.length > 0 && (
        <section
          aria-label={t("coding.sessionPanel.subagentsAria")}
          className="border-b border-border py-3"
        >
          <h3 className="mb-1 flex items-center gap-1.5 text-sm font-medium">
            <Bot aria-hidden="true" className="size-3.5 text-muted-foreground" />
            {t("coding.sessionPanel.subagentsTitle")}
            <span className="ml-auto text-sm font-normal text-muted-foreground tabular-nums">
              {activeSubagents.length}
            </span>
          </h3>
          <TooltipProvider>
            <ul>
              {activeSubagents.map(({ subagent, inActiveTurn, toolItem }) => {
                const stopping = stoppingId === subagent.id;
                const canDirectCancel = Boolean(
                  subagent.sessionId && subagent.childActivity?.canCancel && onCancelSubagent,
                );
                const handleStopSubagent = async () => {
                  if (cancelling || stopping) return;
                  if (canDirectCancel && subagent.sessionId && onCancelSubagent) {
                    setStoppingId(subagent.id);
                    setToolError(undefined);
                    try {
                      await onCancelSubagent(subagent.sessionId);
                    } catch {
                      setToolError(t("coding.sessionPanel.stopSubagentError"));
                    } finally {
                      setStoppingId(undefined);
                    }
                    return;
                  }
                  if (inActiveTurn && onCancelTurn) {
                    setCancelling(true);
                    setToolError(undefined);
                    try {
                      await onCancelTurn();
                    } catch {
                      setToolError(t("coding.sessionPanel.stopTurnError"));
                    } finally {
                      setCancelling(false);
                    }
                    return;
                  }
                  if (!inActiveTurn && toolItem && onAskAgentStopTool && !busy) {
                    setStoppingId(subagent.id);
                    setToolError(undefined);
                    try {
                      await onAskAgentStopTool(toolItem);
                    } catch {
                      setToolError(t("coding.sessionPanel.askStopError"));
                    } finally {
                      setStoppingId(undefined);
                    }
                  }
                };
                const metaBadge = [subagent.typeName, subagent.model, subagent.workspace]
                  .filter(Boolean)
                  .join(" · ");
                const previewText =
                  subagent.childActivity?.activeLabel ||
                  subagent.stateDetail ||
                  subagent.prompt ||
                  t("coding.sessionPanel.subagentRunningFallback");
                return (
                  <li key={subagent.id}>
                    <Collapsible>
                      <div className="flex h-8 min-w-0 items-center gap-1">
                        <CollapsibleTrigger
                          title={subagent.role}
                          className="group/subtask flex h-8 min-w-0 flex-1 items-center gap-2 text-left text-sm outline-none focus-visible:underline"
                        >
                          {subagent.status === "waiting" ? (
                            <CircleDot
                              aria-hidden="true"
                              className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
                            />
                          ) : (
                            <LoaderCircle
                              aria-hidden="true"
                              className="size-4 shrink-0 animate-spin text-foreground motion-reduce:animate-none"
                            />
                          )}
                          <span className="min-w-0 flex-1 truncate text-xs font-medium">
                            {subagent.role}
                          </span>
                          {metaBadge && (
                            <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
                              {metaBadge}
                            </span>
                          )}
                          <ChevronRight
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/subtask:rotate-90"
                          />
                        </CollapsibleTrigger>
                        {(canDirectCancel || (inActiveTurn && onCancelTurn)) && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                disabled={cancelling || stopping}
                                aria-label={t("coding.subagent.stopAria", { role: subagent.role })}
                                className="shrink-0 text-muted-foreground hover:text-destructive"
                                onClick={() => void handleStopSubagent()}
                              >
                                <Square aria-hidden="true" className="size-3 fill-current" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent className="whitespace-nowrap">
                              {canDirectCancel
                                ? t("coding.sessionPanel.stopSubagentTooltip")
                                : t("coding.sessionPanel.stopTurnTooltip")}
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                      <CollapsibleContent>
                        <div className="mb-2 flex flex-col gap-1.5">
                          <pre className="max-h-40 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
                            {previewText}
                          </pre>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
                );
              })}
            </ul>
          </TooltipProvider>
        </section>
      )}

      <section aria-label={t("coding.sessionPanel.activeToolsTitle")} className="py-3">
        <h3 className="mb-1 flex items-center text-sm font-medium">
          {t("coding.sessionPanel.activeToolsTitle")}
          {tasks.length > 0 && (
            <span className="ml-auto text-sm font-normal text-muted-foreground tabular-nums">
              {tasks.length}
            </span>
          )}
        </h3>
        {toolError && (
          <p role="alert" className="mb-1.5 break-words text-xs text-destructive">
            {toolError}
          </p>
        )}
        {tasks.length ? (
          <TooltipProvider>
            <ul>
              {tasks.map(({ item: task, inActiveTurn }) => {
                const preview = toolCallPreview(task);
                const stopping = stoppingId === task.toolCallId;
                const handleCancel = async () => {
                  if (!onCancelTurn || cancelling) return;
                  setCancelling(true);
                  setToolError(undefined);
                  try {
                    await onCancelTurn();
                  } catch {
                    setToolError(t("coding.sessionPanel.stopTurnError"));
                  } finally {
                    setCancelling(false);
                  }
                };
                const handleAskStop = async () => {
                  if (!onAskAgentStopTool || busy || stopping) return;
                  setStoppingId(task.toolCallId);
                  setToolError(undefined);
                  try {
                    await onAskAgentStopTool(task);
                  } catch {
                    setToolError(t("coding.sessionPanel.askStopError"));
                  } finally {
                    setStoppingId(undefined);
                  }
                };
                return (
                  <li key={task.id}>
                    <Collapsible>
                      <div className="flex h-8 min-w-0 items-center gap-1">
                        <CollapsibleTrigger
                          title={task.title}
                          className="group/task flex h-8 min-w-0 flex-1 items-center gap-2.5 text-left text-sm outline-none focus-visible:underline"
                        >
                          <LoaderCircle
                            aria-hidden="true"
                            className="size-4 shrink-0 animate-spin text-muted-foreground"
                          />
                          <span className="min-w-0 flex-1 truncate font-mono text-xs">
                            {task.title}
                          </span>
                          <ChevronRight
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/task:rotate-90"
                          />
                        </CollapsibleTrigger>
                        {inActiveTurn && onCancelTurn && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                disabled={cancelling}
                                aria-label={t("coding.sessionPanel.stopToolAria", {
                                  title: task.title,
                                })}
                                className="shrink-0 text-muted-foreground hover:text-destructive"
                                onClick={() => void handleCancel()}
                              >
                                <Square aria-hidden="true" className="size-3 fill-current" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent className="whitespace-nowrap">
                              {t("coding.sessionPanel.stopTurnTooltip")}
                            </TooltipContent>
                          </Tooltip>
                        )}
                        {!inActiveTurn && onAskAgentStopTool && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                disabled={busy || stopping}
                                aria-label={t("coding.sessionPanel.askStopToolAria", {
                                  title: task.title,
                                })}
                                className="shrink-0 text-muted-foreground hover:text-destructive"
                                onClick={() => void handleAskStop()}
                              >
                                <Square aria-hidden="true" className="size-3 fill-current" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent className="whitespace-nowrap">
                              {busy
                                ? t("coding.sessionPanel.askStopBusy")
                                : t("coding.sessionPanel.askStop")}
                            </TooltipContent>
                          </Tooltip>
                        )}
                        {!inActiveTurn && onDismissTool && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={t("coding.sessionPanel.dismissToolAria", {
                                  title: task.title,
                                })}
                                className="shrink-0 text-muted-foreground hover:text-foreground"
                                onClick={() => onDismissTool(task.toolCallId)}
                              >
                                <X aria-hidden="true" className="size-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent className="whitespace-nowrap">
                              {t("coding.sessionPanel.dismissToolTooltip")}
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                      <CollapsibleContent>
                        <div className="mb-2 flex flex-col gap-1.5">
                          <pre className="max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
                            {preview || t("coding.sessionPanel.runningFallback")}
                          </pre>
                          {inActiveTurn && onCancelTurn && (
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={cancelling}
                                className="gap-1 text-xs"
                                onClick={() => void handleCancel()}
                              >
                                <Square aria-hidden="true" className="size-2.5 fill-current" />
                                {cancelling
                                  ? t("coding.sessionPanel.stopping")
                                  : t("coding.sessionPanel.stopTurnTooltip")}
                              </Button>
                            </div>
                          )}
                          {!inActiveTurn && (onAskAgentStopTool || onDismissTool) && (
                            <div className="flex items-center justify-end gap-1.5">
                              {onAskAgentStopTool && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={busy || stopping}
                                  title={
                                    busy
                                      ? t("coding.sessionPanel.askStopBusy")
                                      : t("coding.sessionPanel.askStopTitle")
                                  }
                                  className="gap-1 text-xs"
                                  onClick={() => void handleAskStop()}
                                >
                                  <Square aria-hidden="true" className="size-2.5 fill-current" />
                                  {stopping
                                    ? t("coding.sessionPanel.notifying")
                                    : t("coding.sessionPanel.askStop")}
                                </Button>
                              )}
                              {onDismissTool && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  title={t("coding.sessionPanel.dismissToolTitle")}
                                  className="text-xs text-muted-foreground"
                                  onClick={() => onDismissTool(task.toolCallId)}
                                >
                                  {t("coding.sessionPanel.dismissToolShort")}
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
                );
              })}
            </ul>
          </TooltipProvider>
        ) : (
          <p className="text-sm text-muted-foreground">
            {sessionId
              ? t("coding.sessionPanel.noActiveTools")
              : t("coding.sessionPanel.contextEmptyNoSession")}
          </p>
        )}
      </section>
    </aside>
  );
}

/** 一行带图标的信息。 */
function Row({ icon, title, children }: { icon: ReactNode; title?: string; children: ReactNode }) {
  return (
    <div className="flex h-8 min-w-0 items-center gap-3 text-sm" title={title}>
      <span className="flex shrink-0 text-muted-foreground [&_svg]:size-4" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </div>
  );
}

/** 标题后面带小箭头的一行，右边是摘要，点开看细节。 */
function Expandable({
  title,
  summary,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  summary: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} asChild>
      <section aria-label={title} className="border-b border-border">
        <CollapsibleTrigger className="group/row flex h-12 w-full items-center gap-1 text-left text-sm outline-none focus-visible:underline">
          <span className="font-medium">{title}</span>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/row:rotate-90"
          />
          <span className="ml-auto flex items-center gap-2 text-sm">{summary}</span>
        </CollapsibleTrigger>
        <CollapsibleContent>{children}</CollapsibleContent>
      </section>
    </Collapsible>
  );
}

/** 「53%」加一根短的胶囊进度条。 */
function Meter({ percent, label }: { percent: number; label: string }) {
  return (
    <>
      <span className="text-muted-foreground tabular-nums">
        <span className="sr-only">{label} </span>
        {percent}%
      </span>
      <span aria-hidden="true" className="relative h-2 w-12 overflow-hidden rounded-full bg-muted">
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-primary"
          style={{ width: `${percent}%` }}
        />
      </span>
    </>
  );
}

function Detail({ children }: { children: ReactNode }) {
  return <p className="pb-3 text-xs text-muted-foreground">{children}</p>;
}
