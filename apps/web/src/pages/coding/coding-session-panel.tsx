import type { CodexClient, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Folder, GitBranch, Laptop, LoaderCircle, Plug } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import { clampPercent } from "../../lib/coding/quota.ts";
import { type CodingTurn, mergeTurns } from "../../lib/coding/thread-reducer.ts";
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
  client: CodexClient;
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
  const tasks = useMemo(
    () => backgroundCommands(mergeTurns(history.data ?? [], live.data ?? [])),
    [history.data, live.data],
  );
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
        <Detail>
          {usage?.modelContextWindow
            ? `这一轮用了 ${usage.last.totalTokens.toLocaleString()} tokens，上下文上限 ${usage.modelContextWindow.toLocaleString()}。`
            : threadId
              ? "这个会话还没有用量数据。"
              : "打开会话后显示。"}
        </Detail>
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
