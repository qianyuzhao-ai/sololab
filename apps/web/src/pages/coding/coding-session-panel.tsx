import type { AgentMcpStatus } from "@sololab/desktop/api";
import {
  ChevronRight,
  Folder,
  Laptop,
  LoaderCircle,
  Minimize2,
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
  buildContextUsageDetails,
  type ContextSessionTotals,
  type ContextUsageDetails,
  formatTokenDelta,
  type NormalizedTurnTokens,
  summarizeTurnUsages,
} from "../../lib/coding/context-usage.ts";
import { resolveLocalMcps } from "../../lib/coding/local-mcps.ts";
import {
  type AgentSessionState,
  type AgentToolCallItem,
  type AgentTurn,
  type AgentUsagePoint,
  looksCompactedUsage,
} from "../../lib/coding/session-reducer.ts";
import { isDesktop } from "../../lib/platform.ts";
import { formatTokens as formatCompactTokens } from "../../lib/usage-format.ts";
import { cn } from "../../lib/utils.ts";
import { CodingBranchPicker } from "./coding-branch-picker.tsx";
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

/** 正在运行中或待审批的工具调用（附带它是否属于当前活跃轮次）。 */
export function activeToolEntries(turns: AgentTurn[]): ActiveToolEntry[] {
  return turns.flatMap((turn) =>
    turn.items
      .filter(
        (item): item is AgentToolCallItem =>
          item.type === "toolCall" && (item.status === "in_progress" || item.status === "pending"),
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
  sessionState,
  localMcps,
  agentName,
  onCompact,
  onOpenPlugins,
  onCancelTurn,
  onAskAgentStopTool,
  onDismissTool,
  className,
}: {
  project?: string;
  sessionId?: string;
  sessionState?: AgentSessionState;
  localMcps?: readonly AgentMcpStatus[];
  agentName?: string;
  onCompact?: () => void;
  onOpenPlugins?: () => void;
  /** 停止当前活跃轮次中正在执行的工具（发送 ACP session/cancel）。 */
  onCancelTurn?: () => Promise<void> | void;
  /** 通知 Agent 停止历史轮遗留的后台常驻任务。 */
  onAskAgentStopTool?: (item: AgentToolCallItem) => Promise<void> | void;
  /** 仅在前端把卡住的工具标为已结束并移出列表，不终止后台进程。 */
  onDismissTool?: (toolCallId: string) => void;
  className?: string;
}) {
  const [branchOpen, setBranchOpen] = useState(false);
  const [branchError, setBranchError] = useState<string>();
  const [cancelling, setCancelling] = useState(false);
  const [stoppingId, setStoppingId] = useState<string>();
  const [toolError, setToolError] = useState<string>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换项目时收起分支弹层并清掉错误提示。
  useEffect(() => {
    setBranchOpen(false);
    setBranchError(undefined);
  }, [project]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换会话时清掉工具停止状态和错误提示。
  useEffect(() => {
    setCancelling(false);
    setStoppingId(undefined);
    setToolError(undefined);
  }, [sessionId]);

  const turns = sessionState?.turns ?? [];
  const tasks = useMemo(() => activeToolEntries(turns), [turns]);
  const usage = sessionState?.usage;
  const usageHistory = sessionState?.usageHistory ?? [];
  const details = useMemo(() => buildContextUsageDetails(sessionState), [sessionState]);
  const turnSummary = useMemo(
    () =>
      details
        ? { latestTurn: details.latestTurn, sessionTotals: details.sessionTotals }
        : summarizeTurnUsages(turns),
    [details, turns],
  );
  const supportsCompact = Boolean(
    sessionState?.availableCommands.some((command) => command.name.toLowerCase() === "compact"),
  );
  const busy = turns.some((turn) => turn.status === "inProgress");
  const contextPercent =
    details?.percent ??
    (usage && usage.size > 0 ? clampPercent((usage.used / usage.size) * 100) : undefined);

  const projectName = project?.split("/").filter(Boolean).at(-1);
  const projectParent = project
    ? shortenHome(project.slice(0, project.lastIndexOf("/")) || "/")
    : "";
  const mcps = useMemo(() => resolveLocalMcps(localMcps), [localMcps]);
  const connectedMcpCount = mcps.filter((item) => item.running).length;

  const hasContextInfo = Boolean(
    details || turnSummary.latestTurn || turnSummary.sessionTotals || usageHistory.length > 0,
  );

  return (
    <aside
      id="coding-session"
      aria-label="会话"
      data-selectable
      className={cn("min-h-0 overflow-auto overscroll-contain bg-background px-4", className)}
    >
      <section aria-label="环境" className="border-b border-border py-3">
        <h3 className="mb-1 text-sm font-medium">环境</h3>
        <Row icon={<Laptop />}>{agentName ? `本机 · ${agentName}` : "本机"}</Row>
        <Row icon={<Folder />} title={project}>
          {project ? (
            <>
              {projectName}
              <span className="text-muted-foreground"> · {projectParent}</span>
            </>
          ) : (
            <span className="text-muted-foreground">没有项目</span>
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
          />
        )}
        {branchError && (
          <p role="alert" className="mt-1 break-words text-xs text-destructive">
            {branchError}
          </p>
        )}
      </section>

      <Expandable
        title="上下文"
        summary={
          contextPercent === undefined ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <Meter percent={contextPercent} label="上下文用量" />
          )
        }
      >
        {hasContextInfo ? (
          <ContextDetail
            details={details}
            latestTurn={turnSummary.latestTurn}
            sessionTotals={turnSummary.sessionTotals}
            history={usageHistory}
            compactAction={
              supportsCompact && sessionId && onCompact
                ? { disabled: busy, onClick: onCompact }
                : undefined
            }
          />
        ) : (
          <Detail>
            {sessionId ? "这个会话还没有用量数据，发一条消息后显示。" : "打开会话后显示。"}
          </Detail>
        )}
      </Expandable>

      <Expandable
        title="连接器"
        summary={
          <span className="text-muted-foreground">
            {mcps.length === 0
              ? "—"
              : connectedMcpCount > 0
                ? `${connectedMcpCount} 个已连接`
                : "未运行"}
          </span>
        }
      >
        {mcps.length === 0 ? (
          <Detail>SoloLab 会话会自动挂载本机笔记、个人记忆、画布与内置浏览器 MCP 服务。</Detail>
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
                        ? "已挂载"
                        : "未启用"
                      : mcp.running
                        ? "已连接"
                        : "未启动"}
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
                管理插件与 MCP
              </Button>
            )}
          </div>
        )}
      </Expandable>

      <section aria-label="进行中的工具" className="py-3">
        <h3 className="mb-1 flex items-center text-sm font-medium">
          进行中的工具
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
                    setToolError("无法停止当前执行，请重试。");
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
                    setToolError("通知 Agent 停止任务失败，请重试。");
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
                                aria-label={`停止 ${task.title}`}
                                className="shrink-0 text-muted-foreground hover:text-destructive"
                                onClick={() => void handleCancel()}
                              >
                                <Square aria-hidden="true" className="size-3 fill-current" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent className="whitespace-nowrap">
                              停止当前执行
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
                                aria-label={`让 Agent 停止 ${task.title}`}
                                className="shrink-0 text-muted-foreground hover:text-destructive"
                                onClick={() => void handleAskStop()}
                              >
                                <Square aria-hidden="true" className="size-3 fill-current" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent className="whitespace-nowrap">
                              {busy ? "当前回复进行中，请稍后再通知 Agent 停止" : "让 Agent 停止"}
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
                                aria-label={`标为已结束 ${task.title}`}
                                className="shrink-0 text-muted-foreground hover:text-foreground"
                                onClick={() => onDismissTool(task.toolCallId)}
                              >
                                <X aria-hidden="true" className="size-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent className="whitespace-nowrap">
                              标为已结束（仅移除显示，不终止后台进程）
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                      <CollapsibleContent>
                        <div className="mb-2 flex flex-col gap-1.5">
                          <pre className="max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
                            {preview || "正在执行…"}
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
                                {cancelling ? "正在停止…" : "停止当前执行"}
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
                                      ? "当前回复进行中，请稍后再通知 Agent 停止"
                                      : "向 Agent 发送指令终止该后台任务"
                                  }
                                  className="gap-1 text-xs"
                                  onClick={() => void handleAskStop()}
                                >
                                  <Square aria-hidden="true" className="size-2.5 fill-current" />
                                  {stopping ? "正在通知…" : "让 Agent 停止"}
                                </Button>
                              )}
                              {onDismissTool && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  title="仅从列表移除，不会终止后台进程"
                                  className="text-xs text-muted-foreground"
                                  onClick={() => onDismissTool(task.toolCallId)}
                                >
                                  标为结束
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
            {sessionId ? "没有正在执行的工具调用。" : "打开会话后显示。"}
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
  children,
}: {
  title: string;
  summary: ReactNode;
  children: ReactNode;
}) {
  return (
    <Collapsible asChild>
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

const formatTokens = (value: number) => value.toLocaleString();

function usageBarTone(percent: number): string {
  if (percent >= 90) return "bg-destructive";
  if (percent >= 80) return "bg-amber-500";
  return "bg-primary";
}

function formatCacheRate(rate: number | null): string {
  return rate !== null ? `${Math.round(rate * 100)}%` : "—";
}

function ContextDetail({
  details,
  latestTurn,
  sessionTotals,
  history,
  compactAction,
}: {
  details: ContextUsageDetails | null;
  latestTurn: NormalizedTurnTokens | null;
  sessionTotals: ContextSessionTotals | null;
  history: AgentUsagePoint[];
  compactAction?: { disabled: boolean; onClick: () => void };
}) {
  return (
    <div className="flex flex-col gap-4 pb-3">
      {details && (
        <div className="flex flex-col gap-1.5">
          <div aria-hidden="true" className="relative h-1.5 rounded-full bg-muted">
            <div
              className={cn(
                "absolute inset-y-0 left-0 rounded-full transition-[width] duration-300",
                usageBarTone(details.percent),
              )}
              style={{ width: `${details.percent}%` }}
            />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono text-xs tabular-nums">
            <span
              className="text-foreground"
              title={`${formatTokens(details.used)} / ${formatTokens(details.size)} tokens`}
            >
              {formatCompactTokens(details.used)} / {formatCompactTokens(details.size)}
            </span>
            <span
              className="text-muted-foreground"
              title={`剩余 ${formatTokens(details.remaining)} tokens`}
            >
              剩余 {formatCompactTokens(details.remaining)}（{details.remainingPercent}%）
            </span>
          </div>
          {details.deltaFromPrevious !== null && (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{details.compacted ? "上下文已压缩" : "较上轮变化"}</span>
              <span
                className={cn(
                  "font-mono tabular-nums",
                  details.compacted && "text-green-600 dark:text-green-400",
                )}
              >
                {formatTokenDelta(details.deltaFromPrevious, formatCompactTokens)}
              </span>
            </div>
          )}
          {details.cost && (
            <p className="text-xs text-muted-foreground tabular-nums">
              会话费用：{details.cost.amount.toFixed(4)} {details.cost.currency}
            </p>
          )}
        </div>
      )}

      {latestTurn && sessionTotals && (
        <table className="w-full text-xs tabular-nums">
          <caption className="sr-only">token 用量：最近一轮和整个会话累计</caption>
          <thead>
            <tr className="text-muted-foreground">
              <th scope="col" className="pb-1 text-left font-normal">
                <span className="sr-only">项目</span>
              </th>
              <th scope="col" className="pb-1 text-right font-normal">
                最近一轮
              </th>
              <th scope="col" className="pb-1 text-right font-normal">
                会话累计（{sessionTotals.turns} 轮）
              </th>
            </tr>
          </thead>
          <tbody>
            <UsageRow
              label="新增输入"
              last={latestTurn.inputTokens}
              total={sessionTotals.inputTokens}
            />
            {latestTurn.cachedReadTokens > 0 || sessionTotals.cachedReadTokens > 0 ? (
              <UsageRow
                label="缓存读取"
                last={latestTurn.cachedReadTokens}
                total={sessionTotals.cachedReadTokens}
              />
            ) : null}
            {latestTurn.cachedWriteTokens > 0 || sessionTotals.cachedWriteTokens > 0 ? (
              <UsageRow
                label="写入缓存"
                last={latestTurn.cachedWriteTokens}
                total={sessionTotals.cachedWriteTokens}
              />
            ) : null}
            <UsageRow
              label="输出"
              last={latestTurn.outputTokens}
              total={sessionTotals.outputTokens}
            />
            {latestTurn.thoughtTokens > 0 || sessionTotals.thoughtTokens > 0 ? (
              <UsageRow
                sub
                label="思考"
                last={latestTurn.thoughtTokens}
                total={sessionTotals.thoughtTokens}
              />
            ) : null}
            {(latestTurn.cacheHitRate !== null || sessionTotals.cacheHitRate !== null) && (
              <tr className="text-muted-foreground">
                <th scope="row" className="py-0.5 text-left font-normal">
                  缓存命中率
                </th>
                <td className="py-0.5 text-right">{formatCacheRate(latestTurn.cacheHitRate)}</td>
                <td className="py-0.5 text-right">{formatCacheRate(sessionTotals.cacheHitRate)}</td>
              </tr>
            )}
            <tr className="border-t border-border font-medium">
              <th scope="row" className="pt-1.5 text-left font-medium">
                合计
              </th>
              <td className="pt-1.5 text-right" title={formatTokens(latestTurn.totalTokens)}>
                {formatCompactTokens(latestTurn.totalTokens)}
              </td>
              <td className="pt-1.5 text-right" title={formatTokens(sessionTotals.totalTokens)}>
                {formatCompactTokens(sessionTotals.totalTokens)}
              </td>
            </tr>
          </tbody>
        </table>
      )}

      {history.length > 0 && <TurnUsageBars history={history} />}

      {compactAction && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={compactAction.disabled}
          className="h-7 w-full gap-1.5 text-xs"
          onClick={compactAction.onClick}
        >
          <Minimize2 aria-hidden="true" className="size-3.5" />
          压缩上下文（/compact）
        </Button>
      )}
    </div>
  );
}

function UsageRow({
  label,
  last,
  total,
  sub = false,
}: {
  label: string;
  last: number;
  total: number;
  sub?: boolean;
}) {
  return (
    <tr className={sub ? "text-muted-foreground" : undefined}>
      <th scope="row" className={cn("py-0.5 text-left font-normal", sub && "pl-3")}>
        {sub ? `其中${label}` : label}
      </th>
      <td className="py-0.5 text-right" title={formatTokens(last)}>
        {formatCompactTokens(last)}
      </td>
      <td className="py-0.5 text-right" title={formatTokens(total)}>
        {formatCompactTokens(total)}
      </td>
    </tr>
  );
}

function TurnUsageBars({ history }: { history: AgentUsagePoint[] }) {
  const peak = Math.max(...history.map((item) => item.used), 1);
  return (
    <section aria-label="每一轮的上下文">
      <h4 className="mb-1 flex items-baseline text-xs font-medium">
        每一轮
        <span className="ml-auto font-normal text-muted-foreground tabular-nums">
          {history.length} 轮
        </span>
      </h4>
      <div className="flex h-12 items-end gap-0.5 border-b border-border">
        {history.map(({ turnId, used, size }, index) => {
          const previous = history[index - 1]?.used;
          const compacted = looksCompactedUsage(previous, used);
          const percent = size > 0 ? clampPercent((used / size) * 100) : undefined;
          const label = [
            `第 ${index + 1} 轮：${formatTokens(used)} tokens`,
            percent === undefined ? "" : `（${percent}%）`,
            compacted ? "，上下文变少了，可能压缩过" : "",
          ].join("");
          return (
            <span
              key={turnId}
              title={label}
              className="group/bar flex h-full min-w-0 flex-1 items-end"
            >
              <span
                className={cn(
                  "w-full rounded-t-sm group-hover/bar:opacity-80",
                  compacted ? "bg-muted-foreground" : "bg-primary",
                )}
                style={{ height: `${Math.max((used / peak) * 100, 2)}%` }}
              />
              <span className="sr-only">{label}</span>
            </span>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">灰色柱表示上下文回落，可能触发了压缩。</p>
    </section>
  );
}
