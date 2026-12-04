import type { AgentMcpStatus } from "@sololab/desktop/api";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Folder, GitBranch, Laptop, LoaderCircle, Plug } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  type AgentSessionState,
  type AgentToolCallItem,
  type AgentTurn,
  type AgentUsagePoint,
  looksCompactedUsage,
} from "../../lib/coding/session-reducer.ts";
import { gitExec } from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";

/** 把 /Users/名字/xxx 写成 ~/xxx，路径短一点。 */
function shortenHome(path: string) {
  return path.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

function clampPercent(value: number) {
  return Math.round(Math.min(100, Math.max(0, value)));
}

/** 正在运行中或待审批的工具调用。 */
export function activeToolCalls(turns: AgentTurn[]): AgentToolCallItem[] {
  return turns.flatMap((turn) =>
    turn.items.filter(
      (item): item is AgentToolCallItem =>
        item.type === "toolCall" && (item.status === "in_progress" || item.status === "pending"),
    ),
  );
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

/** 汇总本会话每轮返回的总 token 用量。 */
function aggregateTurnUsage(turns: AgentTurn[]) {
  let hasData = false;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedReadTokens = 0;
  let cachedWriteTokens = 0;
  let thoughtTokens = 0;
  let totalTokens = 0;
  let last: AgentTurn["usage"] | undefined;
  for (const turn of turns) {
    if (!turn.usage) continue;
    hasData = true;
    last = turn.usage;
    inputTokens += turn.usage.inputTokens;
    outputTokens += turn.usage.outputTokens;
    cachedReadTokens += turn.usage.cachedReadTokens ?? 0;
    cachedWriteTokens += turn.usage.cachedWriteTokens ?? 0;
    thoughtTokens += turn.usage.thoughtTokens ?? 0;
    totalTokens += turn.usage.totalTokens;
  }
  if (!hasData || !last) return undefined;
  return {
    last,
    total: {
      inputTokens,
      outputTokens,
      cachedReadTokens,
      cachedWriteTokens,
      thoughtTokens,
      totalTokens,
    },
  };
}

/**
 * 会话栏：在对话区和右侧面板之间单独的一栏，可以跟右侧面板同时开。
 * 环境（Agent、项目、分支）、上下文用量、连接器（sololab_notes / sololab_memory MCP）、正在执行的工具调用。
 */
export function CodingSessionPanel({
  project,
  sessionId,
  sessionState,
  notesMcp,
  memoryMcp,
  canvasMcp,
  agentName,
  className,
}: {
  project?: string;
  sessionId?: string;
  sessionState?: AgentSessionState;
  notesMcp?: AgentMcpStatus;
  memoryMcp?: AgentMcpStatus;
  canvasMcp?: AgentMcpStatus;
  agentName?: string;
  className?: string;
}) {
  const branch = useQuery({
    queryKey: ["workspace", "session-branch-name", project],
    enabled: isDesktop && Boolean(project),
    retry: false,
    refetchInterval: 10_000,
    queryFn: async () => {
      if (!project) return null;
      const git = async (args: string[]) => {
        const result = await gitExec(project, args);
        return result.exitCode === 0 ? result.stdout.trim() : undefined;
      };
      const name = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
      return (name === "HEAD" ? await git(["rev-parse", "--short", "HEAD"]) : name) ?? null;
    },
  });

  const turns = sessionState?.turns ?? [];
  const tasks = useMemo(() => activeToolCalls(turns), [turns]);
  const usage = sessionState?.usage;
  const usageHistory = sessionState?.usageHistory ?? [];
  const aggregated = useMemo(() => aggregateTurnUsage(turns), [turns]);
  const contextPercent =
    usage && usage.size > 0 ? clampPercent((usage.used / usage.size) * 100) : undefined;

  const projectName = project?.split("/").filter(Boolean).at(-1);
  const projectParent = project
    ? shortenHome(project.slice(0, project.lastIndexOf("/")) || "/")
    : "";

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
        {branch.data && <Row icon={<GitBranch />}>{branch.data}</Row>}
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
        {usage || aggregated ? (
          <ContextDetail
            used={usage?.used}
            size={usage?.size}
            cost={usage?.cost}
            aggregated={aggregated}
            history={usageHistory}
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
            {(() => {
              const mcps = [notesMcp, memoryMcp, canvasMcp].filter((item): item is AgentMcpStatus =>
                Boolean(item),
              );
              if (mcps.length === 0) return "—";
              const connected = mcps.filter((item) => item.running).length;
              return connected > 0 ? `${connected} 个已连接` : "未运行";
            })()}
          </span>
        }
      >
        {(() => {
          const mcps = [notesMcp, memoryMcp].filter((item): item is AgentMcpStatus =>
            Boolean(item),
          );
          if (mcps.length === 0) {
            return <Detail>SoloLab 会话会自动挂载本机笔记与个人记忆 MCP 服务。</Detail>;
          }
          return (
            <ul className="pb-2">
              {mcps.map((mcp) => (
                <li
                  key={mcp.name}
                  className="flex h-8 min-w-0 items-center gap-3 text-sm"
                  title={mcp.url ?? undefined}
                >
                  <Plug aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{mcp.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {mcp.running ? "已连接" : "未启动"}
                  </span>
                </li>
              ))}
            </ul>
          );
        })()}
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
        {tasks.length ? (
          <ul>
            {tasks.map((task) => {
              const preview = toolCallPreview(task);
              return (
                <li key={task.id}>
                  <Collapsible>
                    <CollapsibleTrigger
                      title={task.title}
                      className="group/task flex h-8 w-full min-w-0 items-center gap-3 text-left text-sm outline-none focus-visible:underline"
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
                    <CollapsibleContent>
                      <pre className="mb-2 max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
                        {preview || "正在执行…"}
                      </pre>
                    </CollapsibleContent>
                  </Collapsible>
                </li>
              );
            })}
          </ul>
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

function shortTokens(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (value >= 10_000) return `${Math.round(value / 1000).toLocaleString()}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(value);
}

function ContextDetail({
  used,
  size,
  cost,
  aggregated,
  history,
}: {
  used?: number;
  size?: number;
  cost?: { amount: number; currency: string } | null;
  aggregated?: ReturnType<typeof aggregateTurnUsage>;
  history: AgentUsagePoint[];
}) {
  const usedPercent =
    used !== undefined && size && size > 0 ? Math.min((used / size) * 100, 100) : undefined;
  return (
    <div className="flex flex-col gap-4 pb-3">
      {used !== undefined && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-1 text-xs">
            <span className="text-sm font-medium tabular-nums">{formatTokens(used)}</span>
            {size ? (
              <span className="text-muted-foreground tabular-nums">/ {formatTokens(size)}</span>
            ) : null}
            <span className="text-muted-foreground">tokens</span>
          </div>
          {usedPercent !== undefined && (
            <div aria-hidden="true" className="relative h-1.5 rounded-full bg-muted">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-primary"
                style={{ width: `${usedPercent}%` }}
              />
            </div>
          )}
          {cost && (
            <p className="text-xs text-muted-foreground tabular-nums">
              会话费用：{cost.amount.toFixed(4)} {cost.currency}
            </p>
          )}
        </div>
      )}

      {aggregated && (
        <table className="w-full text-xs tabular-nums">
          <caption className="sr-only">token 用量：最近一次请求和整个会话累计</caption>
          <thead>
            <tr className="text-muted-foreground">
              <th scope="col" className="pb-1 text-left font-normal">
                <span className="sr-only">项目</span>
              </th>
              <th scope="col" className="pb-1 text-right font-normal">
                最近一轮
              </th>
              <th scope="col" className="pb-1 text-right font-normal">
                会话累计
              </th>
            </tr>
          </thead>
          <tbody>
            <UsageRow
              label="输入"
              last={aggregated.last.inputTokens}
              total={aggregated.total.inputTokens}
            />
            {(aggregated.last.cachedReadTokens ?? 0) > 0 ||
            aggregated.total.cachedReadTokens > 0 ? (
              <UsageRow
                sub
                label="缓存命中"
                last={aggregated.last.cachedReadTokens ?? 0}
                total={aggregated.total.cachedReadTokens}
              />
            ) : null}
            {(aggregated.last.cachedWriteTokens ?? 0) > 0 ||
            aggregated.total.cachedWriteTokens > 0 ? (
              <UsageRow
                sub
                label="写入缓存"
                last={aggregated.last.cachedWriteTokens ?? 0}
                total={aggregated.total.cachedWriteTokens}
              />
            ) : null}
            <UsageRow
              label="输出"
              last={aggregated.last.outputTokens}
              total={aggregated.total.outputTokens}
            />
            {(aggregated.last.thoughtTokens ?? 0) > 0 || aggregated.total.thoughtTokens > 0 ? (
              <UsageRow
                sub
                label="思考"
                last={aggregated.last.thoughtTokens ?? 0}
                total={aggregated.total.thoughtTokens}
              />
            ) : null}
            <tr className="border-t border-border font-medium">
              <th scope="row" className="pt-1.5 text-left font-medium">
                合计
              </th>
              <td className="pt-1.5 text-right">{shortTokens(aggregated.last.totalTokens)}</td>
              <td className="pt-1.5 text-right">{shortTokens(aggregated.total.totalTokens)}</td>
            </tr>
          </tbody>
        </table>
      )}

      {history.length > 0 && <TurnUsageBars history={history} />}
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
        {shortTokens(last)}
      </td>
      <td className="py-0.5 text-right" title={formatTokens(total)}>
        {shortTokens(total)}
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
