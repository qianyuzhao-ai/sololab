import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { Button } from "../../components/ui/button.tsx";
import { accountApi } from "../../lib/api.ts";
import { useProviders } from "../../lib/use-providers.ts";

/** 设置 → Agent：所有 agent 一行一个，点进去编辑。按 Figma「设置 · Agent 列表」。 */
export function AgentsPage() {
  const navigate = useNavigate();
  const {
    data: agents,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["agents"],
    queryFn: accountApi.agents,
  });
  const { data: providers } = useProviders();
  // 列表接口里没有模型（在各自的 AgentDO 里），一个个拿详情。agent 不多，够用。
  const details = useQueries({
    queries: (agents ?? []).map((a) => ({
      queryKey: ["agent", a.id],
      queryFn: () => accountApi.agent(a.id),
    })),
  });

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <h1 className="m-0 text-2xl font-semibold">Agent</h1>
          <p className="m-0 text-muted-foreground">
            主 agent 跟你聊天，工作 agent 接它派的活。每个都有自己的性格和模型。
          </p>
        </div>
        <Button onClick={() => navigate({ to: "/settings/agents/new" })} type="button">
          新建 agent
        </Button>
      </header>

      {isPending && <p className="text-muted-foreground">正在加载…</p>}
      {isError && (
        <div className="flex items-center gap-3 rounded-lg bg-muted px-5 py-4">
          <span className="flex-1 text-status-failed">列表没加载出来</span>
          <Button variant="outline" onClick={() => refetch()} type="button">
            重试
          </Button>
        </div>
      )}

      {agents && agents.length > 0 && (
        <ul className="m-0 list-none overflow-hidden rounded-lg bg-muted p-0">
          {agents.map((a, i) => {
            const detail = details[i]?.data;
            const provider = providers?.find((p) => p.id === detail?.model?.providerId);
            const model = detail?.model
              ? `${detail.model.model} · ${provider?.name ?? "Provider 已删除"}`
              : detail
                ? "还没选模型"
                : "";
            const tag = a.isPrimary
              ? "主 agent"
              : detail?.profileOverride
                ? "单独的「关于你」"
                : "";
            return (
              <li key={a.id} className="border-border border-t first:border-t-0">
                <Link
                  to="/settings/agents/$agentId"
                  params={{ agentId: a.id }}
                  className="flex items-center gap-3.5 py-4 pr-3 pl-5 text-foreground no-underline hover:bg-accent"
                >
                  <AgentAvatar color={a.color} size="l" primary={a.isPrimary} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-base">{a.name}</span>
                    <span className="truncate text-sm text-muted-foreground">{model}</span>
                  </span>
                  {tag && <span className="shrink-0 text-xs text-muted-foreground">{tag}</span>}
                  <ChevronRightIcon
                    size={20}
                    aria-hidden="true"
                    className="shrink-0 text-muted-foreground"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <p className="m-0 text-xs text-muted-foreground">点一行进去编辑。主 agent 不能删除。</p>
    </div>
  );
}
