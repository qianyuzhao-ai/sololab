import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { Check, ScrollText, Search, Server } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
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
import { mcpStatusLabel } from "./coding-slash-dialogs.tsx";

/** 读取中、读取失败、读到了。 */
export type Loadable<T> = { state: "loading" } | { state: "error" } | { state: "ready"; data: T };

export type SkillList = { skills: v2.SkillMetadata[]; errors: v2.SkillErrorInfo[] };

const scopeLabel: Record<v2.SkillScope, string> = {
  user: "我的",
  repo: "项目",
  admin: "管理员",
  system: "Codex 自带",
};
const scopeOrder: v2.SkillScope[] = ["user", "repo", "admin", "system"];

/**
 * 「插件」页：Codex 现在能用的 Skill 和 MCP 服务，都来自用户自己的 Codex 配置。只读。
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
  return <CodingPluginsView skills={toLoadable(skills)} servers={toLoadable(servers)} />;
}

function toLoadable<T>(query: { isError: boolean; data?: T }): Loadable<T> {
  if (query.data !== undefined) return { state: "ready", data: query.data };
  if (query.isError) return { state: "error" };
  return { state: "loading" };
}

/** 页面的样子，数据从外面传进来，Storybook 里也用它。 */
export function CodingPluginsView({
  skills,
  servers,
}: {
  skills: Loadable<SkillList>;
  servers: Loadable<v2.McpServerStatus[]>;
}) {
  const [query, setQuery] = useState("");
  const keyword = query.trim().toLowerCase();
  return (
    <main
      aria-label="插件"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <Tabs defaultValue="skill" className="mx-auto w-full max-w-4xl min-w-0 gap-2 px-8 pb-8">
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
          </div>
        </div>
        <TabsContent value="skill" className="min-w-0">
          <Status loadable={skills} />
          {skills.state === "ready" && <SkillPane list={skills.data} keyword={keyword} />}
        </TabsContent>
        <TabsContent value="mcp" className="min-w-0">
          <Status loadable={servers} />
          {servers.state === "ready" && <McpPane servers={servers.data} keyword={keyword} />}
        </TabsContent>
      </Tabs>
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

function McpPane({ servers, keyword }: { servers: v2.McpServerStatus[]; keyword: string }) {
  if (!servers.length)
    return (
      <p className="text-sm text-muted-foreground">
        没有配置 MCP 服务。可以在 ~/.codex/config.toml 里添加。
      </p>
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
