import type { ProviderKind, ProviderView } from "@sololab/protocol";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ProviderLogo } from "../../components/provider-logo.tsx";
import { StatusChip } from "../../components/status-chip.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table.tsx";
import { detailLine, kindLabel, statusLine } from "../../lib/provider-labels.ts";
import { useProviders } from "../../lib/use-providers.ts";
import { ProviderDialog } from "./provider-dialog.tsx";
import { PageHeading } from "./provider-ui.tsx";

type Filter = "all" | "ok" | "failed" | "missing";
const kinds: ProviderKind[] = ["deepseek", "openai", "anthropic", "openai_compatible"];
export function ProvidersPage() {
  const query = useProviders();
  const navigate = useNavigate();
  const [adding, setAdding] = useState<ProviderKind | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const providers = query.data ?? [];
  const missing = kinds.filter((kind) => !providers.some((p) => p.kind === kind));
  const rows: { kind: ProviderKind; provider?: ProviderView }[] = [
    ...providers.map((provider) => ({ kind: provider.kind, provider })),
    ...missing.map((kind) => ({ kind })),
  ];
  const shown = rows.filter(
    (r) => filter === "all" || (filter === "missing" ? !r.provider : r.provider?.status === filter),
  );
  return (
    <div className="flex flex-col gap-5">
      <PageHeading
        title="模型配置"
        description="管理模型来源与连接状态，每个 Agent 可独立选择。"
        action={
          <Button onClick={() => setAdding("deepseek")} type="button">
            添加服务商
          </Button>
        }
      />
      {query.isPending && (
        <p role="status" className="text-muted-foreground">
          正在加载…
        </p>
      )}
      {query.error && (
        <div role="alert" className="flex items-center gap-3">
          <span className="text-status-failed">{query.error.message}</span>
          <Button variant="outline" onClick={() => query.refetch()} type="button">
            重试
          </Button>
        </div>
      )}
      {query.data && (
        <>
          <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0" aria-label="连接状态筛选">
            {(
              [
                ["all", "全部", rows.length],
                ["ok", "可用", providers.filter((p) => p.status === "ok").length],
                ["failed", "连接异常", providers.filter((p) => p.status === "failed").length],
                ["missing", "待配置", missing.length],
              ] as const
            ).map(([value, label, count]) => (
              <Button
                key={value}
                variant={filter === value ? "outline" : "ghost"}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                type="button"
              >
                {label} {count}
              </Button>
            ))}
          </fieldset>
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table className="min-w-180 caption-top border-collapse text-left">
              <TableCaption className="sr-only">模型服务商与连接状态</TableCaption>
              <TableHeader className="[&_tr]:border-b-0 bg-background text-xs text-muted-foreground">
                <TableRow className="border-0 hover:bg-transparent">
                  <TableHead
                    scope="col"
                    className="h-auto whitespace-normal text-muted-foreground px-4 py-3 font-normal"
                  >
                    服务商
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="h-auto whitespace-normal text-muted-foreground px-3 py-3 font-normal"
                  >
                    连接状态
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="h-auto whitespace-normal text-muted-foreground px-3 py-3 font-normal"
                  >
                    模型
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="h-auto whitespace-normal text-muted-foreground px-3 py-3 font-normal"
                  >
                    Agent
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="h-auto whitespace-normal text-muted-foreground px-4 py-3 text-right font-normal"
                  >
                    操作
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="[&_tr:last-child]:border-t bg-muted">
                {shown.map(({ kind, provider }) => {
                  const status = provider ? statusLine(provider) : null;
                  return (
                    <TableRow
                      key={provider?.id ?? kind}
                      className="border-t border-b-0 border-border hover:bg-transparent"
                    >
                      <TableCell className="whitespace-normal px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ProviderLogo kind={kind} />
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="flex items-center gap-2">
                              {provider?.name ??
                                (kind === "openai_compatible" ? "自定义配置" : kindLabel(kind))}
                              {provider?.isDefault && (
                                <span className="rounded-sm bg-primary-soft px-2 text-xs">
                                  默认
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {provider ? detailLine(provider) : "尚未配置 API Key"}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-normal px-3 py-3">
                        <StatusChip tone={status?.tone ?? "neutral"}>
                          {provider
                            ? provider.status === "ok"
                              ? "正常"
                              : provider.status === "failed"
                                ? "连接异常"
                                : "未验证"
                            : "待配置"}
                        </StatusChip>
                      </TableCell>
                      <TableCell className="whitespace-normal px-3 py-3 text-sm tabular-nums">
                        {provider?.models.length ?? "—"}
                      </TableCell>
                      <TableCell className="whitespace-normal px-3 py-3 text-sm tabular-nums">
                        {provider?.agentCount ?? "—"}
                      </TableCell>
                      <TableCell className="whitespace-normal px-4 py-3 text-right">
                        <Button
                          variant={provider?.status === "failed" ? "outline" : "ghost"}
                          onClick={() =>
                            provider
                              ? navigate({
                                  to: "/settings/providers/$providerId",
                                  params: { providerId: provider.id },
                                  search: { tab: "connection" },
                                })
                              : setAdding(kind)
                          }
                          type="button"
                        >
                          {provider
                            ? provider.status === "failed"
                              ? "更新 Key"
                              : "配置"
                            : "开始配置"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {!shown.length && (
              <p className="m-0 bg-muted p-6 text-center text-muted-foreground">
                没有符合条件的配置
              </p>
            )}
          </div>
          <p className="m-0 text-xs text-muted-foreground">
            默认服务商用于新建 Agent，已有配置不受影响。
          </p>
          <p className="m-0 text-xs text-muted-foreground">
            Key 加密保存在服务端，任何界面都只显示末尾 4 位。
          </p>
        </>
      )}
      <ProviderDialog
        key={adding ?? "closed"}
        open={adding !== null}
        initialKind={adding ?? undefined}
        onOpenChange={(open) => !open && setAdding(null)}
      />
    </div>
  );
}
