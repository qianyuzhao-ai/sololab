import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Folder, GitBranch, Laptop, LoaderCircle, Plug } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import { clampPercent } from "../../lib/coding/quota.ts";
import { type CodingTurn, mergeTurns } from "../../lib/coding/thread-reducer.ts";
import { looksCompacted, type TurnTokenUsage } from "../../lib/coding/token-history.ts";
import { cn } from "../../lib/utils.ts";

/** 把 /Users/名字/xxx 写成 ~/xxx，路径短一点。 */
function shortenHome(path: string) {
  return path.replace(/^\/Users\/[^/]+(?=\/|$)/, "~");
}

const mcpStatusLabel: Record<v2.McpServerConnectionStatus, string> = {
  notStarted: "未启动",
  starting: "启动中",
  connected: "已连接",
  authenticationRequired: "需要登录",
  failed: "失败",
  cancelled: "已取消",
  disabled: "已停用",
};

// 连接器默认只列前几个，其余点「显示更多」再展开。
const SERVER_PREVIEW = 3;

type CommandItem = Extract<v2.ThreadItem, { type: "commandExecution" }>;

/**
 * Agent 在后台跑着的命令（比如它启动的 pnpm dev）：
 * Codex 给长时间运行的命令分配一个 processId，进程没退出前这一步一直是 inProgress，回合结束了也一样。
 */
export function backgroundCommands(turns: CodingTurn[]): CommandItem[] {
  return turns.flatMap((turn) =>
    turn.items.filter(
      (item): item is CommandItem =>
        item.type === "commandExecution" && item.status === "inProgress" && Boolean(item.processId),
    ),
  );
}

/** 输出的最后几行，展开后台任务时看一眼它在干什么。 */
function tail(output: string | null, lines = 12) {
  if (!output) return "";
  return output.replace(/\s+$/, "").split("\n").slice(-lines).join("\n");
}

/**
 * 会话栏：在对话区和右侧面板之间单独的一栏，可以跟右侧面板同时开。
 * 环境（本机、项目、分支）、上下文用量、连接器（MCP）、后台任务。
 * 上下文和后台任务直接读对话区已经拿到的会话数据，不另外请求。
 */
export function CodingSessionPanel({
  client,
  project,
  threadId,
  className,
}: {
  client: CodexConnection;
  project?: string;
  threadId?: string;
  className?: string;
}) {
  const branch = useQuery({
    queryKey: ["codex", "workspace-branch-name", project],
    enabled: Boolean(project),
    retry: false,
    refetchInterval: 10_000,
    queryFn: async () => {
      const git = async (args: string[]) => {
        const result = await client.request<v2.CommandExecResponse>("command/exec", {
          command: ["git", "--no-pager", ...args],
          cwd: project,
          sandboxPolicy: { type: "readOnly", networkAccess: false },
          timeoutMs: 5000,
          outputBytesCap: 4096,
        });
        return result.exitCode === 0 ? result.stdout.trim() : undefined;
      };
      const name = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
      // 游离 HEAD 没有分支名，显示提交短号。
      return (name === "HEAD" ? await git(["rev-parse", "--short", "HEAD"]) : name) ?? null;
    },
  });
  const tokenUsage = useQuery<v2.ThreadTokenUsage>({
    queryKey: ["codex", "thread-token-usage", threadId],
    enabled: false,
  });
  const history = useQuery<CodingTurn[]>({
    queryKey: ["codex", "thread-preview", threadId],
    enabled: false,
  });
  const live = useQuery<CodingTurn[]>({
    queryKey: ["codex", "thread-live", threadId],
    enabled: false,
  });
  const mcp = useQuery({
    queryKey: ["codex", "mcp-status", threadId],
    enabled: Boolean(threadId),
    staleTime: 30_000,
    retry: false,
    queryFn: () =>
      client.request<v2.ListMcpServerStatusResponse>("mcpServerStatus/list", {
        threadId: threadId ?? "",
        detail: "toolsAndAuthOnly",
      }),
  });

  const [showAllServers, setShowAllServers] = useState(false);
  const turns = useMemo(
    () => mergeTurns(history.data ?? [], live.data ?? []),
    [history.data, live.data],
  );
  const tasks = useMemo(() => backgroundCommands(turns), [turns]);
  const running = turns.some((turn) => turn.status === "inProgress");
  const usage = tokenUsage.data;
  const contextPercent = usage?.modelContextWindow
    ? clampPercent((usage.last.totalTokens / usage.modelContextWindow) * 100)
    : undefined;
  const servers = mcp.data?.data ?? [];
  const connected = servers.filter((server) => server.runtimeStatus === "connected").length;
  const attention = servers.filter(
    (server) =>
      server.runtimeStatus === "authenticationRequired" || server.runtimeStatus === "failed",
  ).length;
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
        <Row icon={<Laptop />}>本机</Row>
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
        {usage ? (
          <ContextDetail
            client={client}
            project={project}
            threadId={threadId}
            running={running}
            usage={usage}
          />
        ) : (
          <Detail>
            {threadId ? "这个会话还没有用量数据，发一条消息后显示。" : "打开会话后显示。"}
          </Detail>
        )}
      </Expandable>

      <Expandable
        title="连接器"
        summary={
          <span className="text-muted-foreground">
            {!threadId
              ? "—"
              : mcp.isLoading
                ? "读取中…"
                : !servers.length
                  ? "未配置"
                  : attention
                    ? `${attention} 项需要处理`
                    : `${connected} 个已连接`}
          </span>
        }
      >
        {servers.length ? (
          <div className="pb-2">
            <ul>
              {(showAllServers ? servers : servers.slice(0, SERVER_PREVIEW)).map((server) => (
                <li key={server.name} className="flex h-8 min-w-0 items-center gap-3 text-sm">
                  <Plug aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{server.name}</span>
                  <span
                    className={cn(
                      "shrink-0 text-xs",
                      server.runtimeStatus === "failed"
                        ? "text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {server.runtimeStatus ? mcpStatusLabel[server.runtimeStatus] : "未知"}
                  </span>
                </li>
              ))}
            </ul>
            {servers.length > SERVER_PREVIEW && (
              <button
                type="button"
                aria-expanded={showAllServers}
                onClick={() => setShowAllServers((value) => !value)}
                className="flex h-8 items-center text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
              >
                {showAllServers ? "隐藏" : `显示更多（还有 ${servers.length - SERVER_PREVIEW} 个）`}
              </button>
            )}
          </div>
        ) : (
          <Detail>{threadId ? "Codex 没有配置 MCP 服务。" : "打开会话后显示。"}</Detail>
        )}
      </Expandable>

      <section aria-label="后台任务" className="py-3">
        <h3 className="mb-1 flex items-center text-sm font-medium">
          后台任务
          {tasks.length > 0 && (
            <span className="ml-auto text-sm font-normal text-muted-foreground tabular-nums">
              {tasks.length}
            </span>
          )}
        </h3>
        {tasks.length ? (
          <ul>
            {tasks.map((task) => (
              <li key={task.id}>
                <Collapsible>
                  <CollapsibleTrigger
                    title={`${task.command}\n${task.cwd}`}
                    className="group/task flex h-8 w-full min-w-0 items-center gap-3 text-left text-sm outline-none focus-visible:underline"
                  >
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-4 shrink-0 animate-spin text-muted-foreground"
                    />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">
                      {task.command}
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/task:rotate-90"
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <pre className="mb-2 max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
                      {tail(task.aggregatedOutput) || "还没有输出。"}
                    </pre>
                  </CollapsibleContent>
                </Collapsible>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {threadId ? "没有在跑的后台任务。" : "打开会话后显示。"}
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

/** 一行「名字 …… 数字」，sub 是上一行的其中一部分，缩进显示。 */
function StatRow({ label, value, sub = false }: { label: string; value: string; sub?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 text-xs", sub && "pl-3")}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * 上下文展开后的细节：
 * 顶上一根总量条（标出自动压缩的位置），下面一行「距自动压缩还剩」和压缩按钮，
 * 再下面一张表把「最近一次请求」和「整个会话累计」并排对照，最后是每一轮的变化和估算消耗。
 * Codex 只给 token 的分项，拿不到「系统提示、工具、文件、历史各占多少」。
 */
function ContextDetail({
  client,
  project,
  threadId,
  running,
  usage,
}: {
  client: CodexConnection;
  project?: string;
  threadId?: string;
  running: boolean;
  usage: v2.ThreadTokenUsage;
}) {
  const history = useQuery<TurnTokenUsage[]>({
    queryKey: ["codex", "thread-token-history", threadId],
    enabled: false,
  });
  const { last, total, modelContextWindow: window } = usage;
  const autoCompact = useAutoCompactLimit(client, project, window);
  const turns = history.data ?? [];
  const usedPercent = window ? Math.min((last.totalTokens / window) * 100, 100) : undefined;
  const compactPercent =
    window && autoCompact.limit !== undefined ? (autoCompact.limit / window) * 100 : undefined;

  return (
    <div className="flex flex-col gap-4 pb-3">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline gap-1 text-xs">
          <span className="text-sm font-medium tabular-nums">{formatTokens(last.totalTokens)}</span>
          {window ? (
            <span className="text-muted-foreground tabular-nums">/ {formatTokens(window)}</span>
          ) : null}
          <span className="text-muted-foreground">tokens</span>
        </div>
        {usedPercent !== undefined && (
          <div aria-hidden="true" className="relative h-1.5 rounded-full bg-muted">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-primary"
              style={{ width: `${usedPercent}%` }}
            />
            {compactPercent !== undefined && compactPercent < 100 && (
              <div
                className="absolute -inset-y-0.5 w-0.5 rounded-full bg-foreground"
                style={{ left: `${compactPercent}%` }}
                title="自动压缩的位置"
              />
            )}
          </div>
        )}
        {threadId && (
          <CompactRow
            client={client}
            threadId={threadId}
            running={running}
            used={last.totalTokens}
            limit={autoCompact.limit}
            configured={autoCompact.configured}
          />
        )}
      </div>

      <table className="w-full text-xs tabular-nums">
        <caption className="sr-only">token 用量：最近一次请求和整个会话累计</caption>
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="pb-1 text-left font-normal">
              <span className="sr-only">项目</span>
            </th>
            <th scope="col" className="pb-1 text-right font-normal">
              最近一次
            </th>
            <th scope="col" className="pb-1 text-right font-normal">
              会话累计
            </th>
          </tr>
        </thead>
        <tbody>
          <UsageRow label="输入" last={last.inputTokens} total={total.inputTokens} />
          <UsageRow
            sub
            label="缓存命中"
            last={last.cachedInputTokens}
            total={total.cachedInputTokens}
          />
          {last.cacheWriteInputTokens > 0 || total.cacheWriteInputTokens > 0 ? (
            <UsageRow
              sub
              label="写入缓存"
              last={last.cacheWriteInputTokens}
              total={total.cacheWriteInputTokens}
            />
          ) : null}
          <UsageRow label="输出" last={last.outputTokens} total={total.outputTokens} />
          <UsageRow
            sub
            label="思考"
            last={last.reasoningOutputTokens}
            total={total.reasoningOutputTokens}
          />
          <tr className="border-t border-border font-medium">
            <th scope="row" className="pt-1.5 text-left font-medium">
              合计
            </th>
            <td className="pt-1.5 text-right">{shortTokens(last.totalTokens)}</td>
            <td className="pt-1.5 text-right">{shortTokens(total.totalTokens)}</td>
          </tr>
        </tbody>
      </table>

      {turns.length > 0 && <TurnUsageBars turns={turns} />}

      {threadId && <ThreadCost client={client} threadId={threadId} />}
    </div>
  );
}

/** 表里的一行。数字用 k 缩写（鼠标停上去看精确值），sub 是上一行的其中一部分。 */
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

/**
 * 每一轮结束时的上下文，一根柱子一轮，最高的那轮顶满。少了两成以上的那一轮多半压缩过。
 * 只有打开 App 之后跑的轮次，历史轮次 Codex 不回传用量。
 */
function TurnUsageBars({ turns }: { turns: TurnTokenUsage[] }) {
  // 按最大的那一轮定高度，变化才看得出来；占上限多少放在悬停提示里。
  const peak = Math.max(...turns.map(({ usage }) => usage.totalTokens), 1);
  return (
    <section aria-label="每一轮的上下文">
      <h4 className="mb-1 flex items-baseline text-xs font-medium">
        每一轮
        <span className="ml-auto font-normal text-muted-foreground tabular-nums">
          {turns.length} 轮
        </span>
      </h4>
      <div className="flex h-12 items-end gap-0.5 border-b border-border">
        {turns.map(({ turnId, usage, window }, index) => {
          const previous = turns[index - 1]?.usage.totalTokens;
          const compacted = looksCompacted(previous, usage.totalTokens);
          const percent = window ? clampPercent((usage.totalTokens / window) * 100) : undefined;
          const label = [
            `第 ${index + 1} 轮：${formatTokens(usage.totalTokens)} tokens`,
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
                style={{ height: `${Math.max((usage.totalTokens / peak) * 100, 2)}%` }}
              />
              <span className="sr-only">{label}</span>
            </span>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        只有打开 App 之后的轮次；灰色那轮上下文变少了，多半是压缩过。
      </p>
    </section>
  );
}

const fromMicros = (value: bigint | number) => (Number(value) / 1_000_000).toFixed(2);

/** account/usage/read 带会话 ID：按模型、思考强度、速度分组的估算消耗。展开时才请求。 */
function ThreadCost({ client, threadId }: { client: CodexConnection; threadId: string }) {
  const cost = useQuery({
    queryKey: ["codex", "thread-cost", threadId],
    staleTime: 30_000,
    retry: false,
    queryFn: () =>
      client.request<v2.GetAccountTokenUsageResponse>("account/usage/read", { threadId }),
  });
  const usage = cost.data?.threadUsage;
  // 读不到（比如 API Key 登录没有额度）就整段不显示。
  if (cost.isError || (cost.isSuccess && !usage)) return null;
  return (
    <section aria-label="估算消耗">
      <h4 className="mb-1 text-xs font-medium">估算消耗</h4>
      {!usage ? (
        <p className="text-xs text-muted-foreground">读取中…</p>
      ) : (
        <dl className="flex flex-col gap-1">
          <StatRow
            label="订阅额度"
            value={
              usage.estimatedUsageUsdMicros == null
                ? fromMicros(usage.estimatedUsageCreditsMicros)
                : `${fromMicros(usage.estimatedUsageCreditsMicros)}（约 $${fromMicros(usage.estimatedUsageUsdMicros)}）`
            }
          />
          {usage.groups.map((group) => (
            <StatRow
              key={`${group.model}-${group.reasoningEffort}-${group.speed}`}
              sub
              label={[group.model ?? "未知模型", group.reasoningEffort, group.speed]
                .filter(Boolean)
                .join(" · ")}
              value={
                group.totalTokens == null
                  ? "—"
                  : `${formatTokens(Number(group.totalTokens))} tokens`
              }
            />
          ))}
        </dl>
      )}
    </section>
  );
}

/** 230000 → 230k、1234567 → 1.23M，表里一眼看大小；精确值放在 title 里。 */
function shortTokens(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (value >= 10_000) return `${Math.round(value / 1000).toLocaleString()}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(value);
}

// Codex 没配 model_auto_compact_token_limit 时，按上下文上限的九成算（跟 Codex 默认的做法一致，是估算）。
const DEFAULT_AUTO_COMPACT_RATIO = 0.9;

/**
 * 自动压缩的阈值：优先读用户 Codex 配置里的 model_auto_compact_token_limit，没配就按上限九成估。
 * 配的值比上下文上限还大时（比如换了个窗口更小的模型），按上限算，不然「还剩」会比上限还多。
 */
function useAutoCompactLimit(
  client: CodexConnection,
  project: string | undefined,
  window: number | null,
) {
  const config = useQuery({
    queryKey: ["codex", "config", project],
    staleTime: 60_000,
    retry: false,
    queryFn: () => client.request<v2.ConfigReadResponse>("config/read", { cwd: project ?? null }),
  });
  const configured = config.data?.config.model_auto_compact_token_limit;
  if (configured != null) {
    const value = Number(configured);
    return { limit: window ? Math.min(value, window) : value, configured: true };
  }
  return {
    limit: window ? Math.floor(window * DEFAULT_AUTO_COMPACT_RATIO) : undefined,
    configured: false,
  };
}

/** 「距自动压缩还剩多少」和主动压缩按钮。 */
function CompactRow({
  client,
  threadId,
  running,
  used,
  limit,
  configured,
}: {
  client: CodexConnection;
  threadId: string;
  running: boolean;
  used: number;
  limit?: number;
  configured: boolean;
}) {
  const [state, setState] = useState<"idle" | "starting" | "started" | "failed">("idle");
  const remaining = limit === undefined ? undefined : Math.max(limit - used, 0);

  const compact = async () => {
    setState("starting");
    try {
      await client.request("thread/compact/start", { threadId });
      setState("started");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-3">
        <span
          className="min-w-0 flex-1 text-xs text-muted-foreground"
          title={
            limit === undefined
              ? undefined
              : `自动压缩阈值 ${limit.toLocaleString()} tokens${configured ? "（Codex 配置）" : "（按上限九成估算）"}`
          }
        >
          {remaining === undefined
            ? "不知道自动压缩的阈值"
            : remaining === 0
              ? "已到自动压缩阈值"
              : `距自动压缩还剩 ${shortTokens(remaining)}`}
        </span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={running || state === "starting"}
          title={running ? "这一轮结束后才能压缩" : undefined}
          onClick={() => void compact()}
        >
          压缩会话
        </Button>
      </div>
      {state === "started" && (
        <p role="status" className="text-xs text-muted-foreground">
          已开始压缩，完成后对话里会多一条「压缩上下文」的记录。
        </p>
      )}
      {state === "failed" && (
        <p role="alert" className="text-xs text-destructive">
          压缩失败，请稍后再试。
        </p>
      )}
    </div>
  );
}
