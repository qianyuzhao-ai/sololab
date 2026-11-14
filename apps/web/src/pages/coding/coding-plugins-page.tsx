import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  FilePlus,
  FolderInput,
  LogIn,
  Plus,
  ScrollText,
  Search,
  Server,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "../../components/ui/item.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs.tsx";
import {
  addMcpServer,
  createSkill,
  importSkill,
  type McpDraft,
  readUserConfig,
  removeMcpServer,
  type SkillDraft,
  startMcpLogin,
} from "../../lib/coding/codex-plugins.ts";
import { openExternal, pickFolder } from "../../lib/desktop.ts";
import { AddMcpDialog, CreateSkillDialog, RemoveMcpDialog } from "./coding-plugin-dialogs.tsx";
import { mcpStatusLabel } from "./coding-slash-dialogs.tsx";
import { type RowAction, RowMenuButton } from "./row-actions.tsx";

/** 读取中、读取失败、读到了。 */
export type Loadable<T> = { state: "loading" } | { state: "error" } | { state: "ready"; data: T };

export type SkillList = { skills: v2.SkillMetadata[]; errors: v2.SkillErrorInfo[] };

/** 插件页能做的改动。都会写本机 Codex 的配置。 */
export type PluginActions = {
  /** 用户自己 config.toml 里的 MCP 服务名：只有这些能删，项目和插件带来的不动。 */
  removableServers: string[];
  createSkill: (draft: SkillDraft) => Promise<void>;
  /** 选文件夹导入。取消时返回 undefined，导入成功返回 Skill 名字。 */
  importSkill: () => Promise<string | undefined>;
  addMcp: (draft: McpDraft) => Promise<void>;
  removeMcp: (name: string) => Promise<void>;
  /** 打开浏览器走 OAuth 登录。登录完成后列表自己会刷新。 */
  loginMcp: (name: string) => Promise<void>;
};

const scopeLabel: Record<v2.SkillScope, string> = {
  user: "我的",
  repo: "项目",
  admin: "管理员",
  system: "Codex 自带",
};
const scopeOrder: v2.SkillScope[] = ["user", "repo", "admin", "system"];

/**
 * 「插件」页：Codex 现在能用的 Skill 和 MCP 服务，可以添加 Skill、添加和删除 MCP。
 * 显示在对话区的位置，左栏不动。
 */
export function CodingPluginsPage({
  client,
  project,
  threadId,
}: {
  client: CodexConnection;
  /** 当前项目：项目里的 Skill 也要列出来。 */
  project?: string;
  /** 有会话时带上，MCP 的连接状态才是这个会话实际连上的。 */
  threadId?: string;
}) {
  const queryClient = useQueryClient();
  const skills = useQuery({
    queryKey: ["codex", "plugins", "skills", project ?? null],
    queryFn: async (): Promise<SkillList> => {
      const response = await client.request<v2.SkillsListResponse>("skills/list", {
        cwds: project ? [project] : [],
      });
      // 传了多个目录时同一个 Skill 会重复出现，按路径去重。
      const seen = new Set<string>();
      return {
        skills: response.data
          .flatMap((entry) => entry.skills)
          .filter((skill) => !seen.has(skill.path) && seen.add(skill.path)),
        errors: response.data.flatMap((entry) => entry.errors),
      };
    },
    staleTime: 0,
    retry: false,
  });
  const servers = useQuery({
    queryKey: ["codex", "plugins", "mcp", threadId ?? null],
    queryFn: async () => {
      const all: v2.McpServerStatus[] = [];
      let cursor: string | null = null;
      do {
        const page: v2.ListMcpServerStatusResponse =
          await client.request<v2.ListMcpServerStatusResponse>("mcpServerStatus/list", {
            cursor,
            threadId: threadId ?? null,
            detail: "toolsAndAuthOnly",
          });
        all.push(...page.data);
        cursor = page.nextCursor;
      } while (cursor);
      return all;
    },
    staleTime: 0,
    retry: false,
  });
  const userConfig = useQuery({
    queryKey: ["codex", "plugins", "user-config"],
    queryFn: () => readUserConfig(client),
    staleTime: 0,
    retry: false,
  });

  // 改完以后，插件页、输入框的 / 菜单、/mcp 和会话栏里的缓存都要重读。
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["codex", "plugins"] }),
      queryClient.invalidateQueries({ queryKey: ["codex", "skills"] }),
      queryClient.invalidateQueries({ queryKey: ["codex", "mcp-status"] }),
    ]);
  };
  // OAuth 登录在浏览器里完成，Codex 会发通知过来。
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh 每次渲染都是新的，只按 client 订阅一次。
  useEffect(() => client.on("mcpServer/oauthLogin/completed", () => void refresh()), [client]);

  const actions: PluginActions = {
    removableServers: Object.keys(userConfig.data?.mcpServers ?? {}),
    createSkill: async (draft) => {
      await createSkill(client, draft);
      await refresh();
    },
    importSkill: async () => {
      const folder = await pickFolder("选择要导入的 Skill 文件夹（里面要有 SKILL.md）");
      if (!folder) return undefined;
      const name = await importSkill(client, folder);
      await refresh();
      return name;
    },
    addMcp: async (draft) => {
      await addMcpServer(client, draft);
      await refresh();
    },
    removeMcp: async (name) => {
      await removeMcpServer(client, name);
      await refresh();
    },
    loginMcp: async (name) => {
      await openExternal(await startMcpLogin(client, name, threadId));
    },
  };
  return (
    <CodingPluginsView
      skills={toLoadable(skills)}
      servers={toLoadable(servers)}
      actions={actions}
    />
  );
}

function toLoadable<T>(query: { isError: boolean; data?: T }): Loadable<T> {
  if (query.data !== undefined) return { state: "ready", data: query.data };
  if (query.isError) return { state: "error" };
  return { state: "loading" };
}

type Notice = { kind: "ok" | "error"; text: string };

function errorText(failure: unknown, fallback: string) {
  return failure instanceof Error && failure.message ? failure.message : fallback;
}

/** 页面的样子，数据从外面传进来，Storybook 里也用它。没有 actions 时只读。 */
export function CodingPluginsView({
  skills,
  servers,
  actions,
}: {
  skills: Loadable<SkillList>;
  servers: Loadable<v2.McpServerStatus[]>;
  actions?: PluginActions;
}) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("skill");
  const [dialog, setDialog] = useState<"mcp" | "skill">();
  const [removing, setRemoving] = useState<string>();
  const [notice, setNotice] = useState<Notice>();
  const keyword = query.trim().toLowerCase();

  async function run(work: () => Promise<string | undefined>, fallback: string) {
    setNotice(undefined);
    try {
      const text = await work();
      if (text) setNotice({ kind: "ok", text });
    } catch (failure) {
      setNotice({ kind: "error", text: errorText(failure, fallback) });
    }
  }

  const serverActions = (server: v2.McpServerStatus): RowAction[] => {
    if (!actions) return [];
    const list: RowAction[] = [];
    if (
      server.httpOrigin &&
      (server.authStatus === "notLoggedIn" || server.runtimeStatus === "authenticationRequired")
    )
      list.push({
        key: "login",
        label: "登录",
        icon: LogIn,
        onSelect: () =>
          void run(async () => {
            await actions.loginMcp(server.name);
            return `已在浏览器里打开「${server.name}」的登录页，登录完成后这里会自动更新。`;
          }, "没能开始登录。"),
      });
    if (actions.removableServers.includes(server.name))
      list.push({
        key: "remove",
        label: "删除",
        icon: Trash2,
        destructive: true,
        separatorBefore: list.length > 0,
        onSelect: () => setRemoving(server.name),
      });
    return list;
  };

  return (
    <main
      aria-label="插件"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <Tabs
        value={tab}
        onValueChange={setTab}
        className="mx-auto w-full max-w-4xl min-w-0 gap-2 px-8 pb-8"
      >
        {/* 标题、切换、搜索固定在顶上，列表长了往下滑也看得到。 */}
        <div className="sticky top-0 z-10 flex flex-col gap-6 bg-background pt-8 pb-4">
          <h1 className="text-2xl font-medium">插件</h1>
          <div className="flex flex-wrap items-center gap-3">
            <TabsList>
              <TabsTrigger value="skill">Skill</TabsTrigger>
              <TabsTrigger value="mcp">MCP</TabsTrigger>
            </TabsList>
            <InputGroup className="ml-auto w-64">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                placeholder="搜索"
                aria-label="搜索 Skill 和 MCP 服务"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </InputGroup>
            {actions && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button>
                    <Plus /> 添加 <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-max min-w-44 whitespace-nowrap">
                  <DropdownMenuItem onSelect={() => setDialog("skill")}>
                    <FilePlus /> 新建 Skill
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() =>
                      void run(async () => {
                        const name = await actions.importSkill();
                        if (!name) return undefined;
                        setTab("skill");
                        return `已导入 Skill「${name}」。`;
                      }, "导入失败。")
                    }
                  >
                    <FolderInput /> 从文件夹导入 Skill
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setDialog("mcp")}>
                    <Server /> 添加 MCP 服务
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          {notice && (
            <p
              role={notice.kind === "error" ? "alert" : "status"}
              className={`text-sm ${notice.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}
            >
              {notice.text}
            </p>
          )}
        </div>
        <TabsContent value="skill" className="min-w-0">
          <Status loadable={skills} />
          {skills.state === "ready" && <SkillPane list={skills.data} keyword={keyword} />}
        </TabsContent>
        <TabsContent value="mcp" className="min-w-0">
          <Status loadable={servers} />
          {servers.state === "ready" && (
            <McpPane
              servers={servers.data}
              keyword={keyword}
              actionsOf={actions ? serverActions : undefined}
            />
          )}
        </TabsContent>
      </Tabs>
      {actions && (
        <>
          <CreateSkillDialog
            open={dialog === "skill"}
            onOpenChange={(open) => setDialog(open ? "skill" : undefined)}
            onSubmit={async (draft) => {
              await actions.createSkill(draft);
              setTab("skill");
              setNotice({ kind: "ok", text: `已新建 Skill「${draft.name.trim()}」。` });
            }}
          />
          <AddMcpDialog
            open={dialog === "mcp"}
            onOpenChange={(open) => setDialog(open ? "mcp" : undefined)}
            existing={servers.state === "ready" ? servers.data.map((server) => server.name) : []}
            onSubmit={async (draft) => {
              await actions.addMcp(draft);
              setTab("mcp");
              setNotice({ kind: "ok", text: `已添加 MCP 服务「${draft.name.trim()}」。` });
            }}
          />
          <RemoveMcpDialog
            name={removing}
            onOpenChange={(open) => !open && setRemoving(undefined)}
            onConfirm={(name) =>
              void run(async () => {
                await actions.removeMcp(name);
                return `已删除 MCP 服务「${name}」。`;
              }, "删除失败。")
            }
          />
        </>
      )}
    </main>
  );
}

function matches(keyword: string, ...texts: (string | null | undefined)[]) {
  return !keyword || texts.some((text) => text?.toLowerCase().includes(keyword));
}

function Status({ loadable }: { loadable: Loadable<unknown> }) {
  if (loadable.state === "loading")
    return (
      <p role="status" className="text-sm text-muted-foreground">
        正在读取…
      </p>
    );
  if (loadable.state === "error")
    return <p className="text-sm text-destructive">读取失败，请稍后再试。</p>;
  return null;
}

function skillDescription(skill: v2.SkillMetadata) {
  return skill.interface?.shortDescription || skill.shortDescription || skill.description;
}

function SkillPane({ list, keyword }: { list: SkillList; keyword: string }) {
  if (!list.skills.length && !list.errors.length)
    return <p className="text-sm text-muted-foreground">没有可用的 Skill。</p>;
  const shown = list.skills.filter((skill) =>
    matches(keyword, skill.name, skill.interface?.displayName, skillDescription(skill)),
  );
  const groups = scopeOrder
    .map((scope) => ({ scope, skills: shown.filter((skill) => skill.scope === scope) }))
    .filter((group) => group.skills.length);
  return (
    <div data-selectable className="flex flex-col gap-8">
      {keyword && !shown.length && (
        <p className="text-sm text-muted-foreground">没有匹配的 Skill。</p>
      )}
      {groups.map(({ scope, skills }) => (
        <section key={scope} aria-label={scopeLabel[scope]} className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-base font-medium">
            {scopeLabel[scope]}
            <Badge variant="secondary">{skills.length}</Badge>
          </h2>
          <ItemGroup className="gap-0">
            {skills.map((skill) => (
              <Item
                key={skill.path}
                role="listitem"
                className="rounded-none border-x-0 border-t-0 border-b-border px-0 last:border-b-transparent"
                title={skill.path}
              >
                <ItemMedia variant="icon">
                  <ScrollText />
                </ItemMedia>
                <ItemContent className="min-w-0">
                  <ItemTitle>
                    {skill.interface?.displayName || skill.name}
                    {skill.pluginId && <Badge variant="secondary">{skill.pluginId}</Badge>}
                    {!skill.enabled && <Badge variant="outline">已停用</Badge>}
                  </ItemTitle>
                  <ItemDescription className="line-clamp-1">
                    {skillDescription(skill)}
                  </ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </section>
      ))}
      {list.errors.length > 0 && (
        <section aria-label="读取出错" className="flex flex-col gap-2">
          <h2 className="text-base font-medium">读取出错</h2>
          {list.errors.map((error) => (
            <p key={error.path} className="text-sm text-destructive">
              {error.message}
              <span className="block text-xs text-muted-foreground">{error.path}</span>
            </p>
          ))}
        </section>
      )}
    </div>
  );
}

function McpPane({
  servers,
  keyword,
  actionsOf,
}: {
  servers: v2.McpServerStatus[];
  keyword: string;
  /** 每一行「…」菜单里的操作；只读时不传。 */
  actionsOf?: (server: v2.McpServerStatus) => RowAction[];
}) {
  if (!servers.length)
    return (
      <p className="text-sm text-muted-foreground">还没有 MCP 服务。点右上角「添加」加一个。</p>
    );
  const shown = servers.filter((server) => matches(keyword, server.name, server.pluginId));
  if (!shown.length) return <p className="text-sm text-muted-foreground">没有匹配的 MCP 服务。</p>;
  return (
    <Table data-selectable>
      <TableHeader>
        <TableRow>
          <TableHead>服务</TableHead>
          <TableHead>类型</TableHead>
          <TableHead>工具</TableHead>
          <TableHead>状态</TableHead>
          {actionsOf && <TableHead className="w-10" aria-label="操作" />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {shown.map((server) => {
          const tools = Object.values(server.tools).flatMap((tool) =>
            tool ? [tool.title || tool.name] : [],
          );
          return (
            <TableRow key={server.name}>
              <TableCell>
                <div className="flex items-center gap-3">
                  <Server aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <div className="flex min-w-0 flex-col">
                    <span className="font-medium">{server.name}</span>
                    {server.pluginId && (
                      <span className="text-muted-foreground">由 {server.pluginId} 插件提供</span>
                    )}
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <span className="flex items-center gap-2">
                  {server.httpOrigin ? "远程" : "本机"}
                  {server.pluginId && <Badge variant="secondary">插件</Badge>}
                </span>
              </TableCell>
              <TableCell
                className="max-w-64 truncate text-muted-foreground"
                title={tools.join("\n") || undefined}
              >
                {server.toolsError ? (
                  <span className="text-destructive">读取失败：{server.toolsError}</span>
                ) : tools.length ? (
                  `${tools.length} 个`
                ) : (
                  "无"
                )}
              </TableCell>
              <TableCell>
                <McpStatus server={server} />
              </TableCell>
              {actionsOf && (
                <TableCell>
                  <RowMenuButton actions={actionsOf(server)} label={`${server.name} 的操作`} />
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function McpStatus({ server }: { server: v2.McpServerStatus }) {
  if (server.runtimeStatus === "connected")
    return <Check aria-label={mcpStatusLabel.connected} className="size-4" />;
  if (server.runtimeStatus)
    return <span className="text-muted-foreground">{mcpStatusLabel[server.runtimeStatus]}</span>;
  // 没开会话时拿不到连接状态，至少把「要登录」提示出来。
  if (server.authStatus === "notLoggedIn")
    return <span className="text-muted-foreground">未登录</span>;
  return <span className="text-muted-foreground">在会话中连接</span>;
}
