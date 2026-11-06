import { Link } from "@tanstack/react-router";
import { statusLine } from "../../lib/provider-labels.ts";
import { useProviders } from "../../lib/use-providers.ts";
import { ProviderConnection } from "./provider-connection.tsx";
import { ProviderModelsList } from "./provider-models-list.tsx";
import { PageHeading, ProviderBreadcrumb } from "./provider-ui.tsx";

export type ProviderTab = "connection" | "models";
export function ProviderDetailPage({ providerId, tab }: { providerId: string; tab: ProviderTab }) {
  const query = useProviders();
  const provider = query.data?.find((p) => p.id === providerId);
  if (query.isPending) return <p role="status">正在读取配置…</p>;
  if (!provider)
    return (
      <div role="alert">
        {query.error?.message ?? "找不到这个服务商"}{" "}
        <Link to="/settings/providers" className="text-primary">
          回到模型配置
        </Link>
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      <ProviderBreadcrumb provider={provider} />
      <PageHeading
        title={provider.name}
        description={`${provider.baseUrl ? new URL(provider.baseUrl).host : "官方接口"} · ${statusLine(provider).text}${provider.agentCount !== undefined ? ` · ${provider.agentCount} 个 Agent 在用` : ""}`}
      />
      <nav className="flex gap-2 border-b border-border" aria-label="服务商配置">
        {(
          [
            ["connection", "连接设置"],
            ["models", "模型列表"],
          ] as const
        ).map(([value, label]) => (
          <Link
            key={value}
            to="/settings/providers/$providerId"
            params={{ providerId }}
            search={{ tab: value }}
            replace
            aria-current={tab === value ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2.5 no-underline ${tab === value ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "connection" ? (
        <ProviderConnection key={providerId} provider={provider} />
      ) : (
        <ProviderModelsList provider={provider} />
      )}
    </div>
  );
}
