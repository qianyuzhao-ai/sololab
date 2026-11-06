import type { ProviderModel } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { providersApi, usageApi } from "../../lib/api.ts";
import { useProviderActions, useProviders } from "../../lib/use-providers.ts";
import { ModelPricePanel } from "./model-price-panel.tsx";
import { ProviderModelForm } from "./provider-model-form.tsx";
import {
  Capability,
  DetailRow,
  formatTokens,
  PageHeading,
  ProviderBreadcrumb,
  panelClass,
} from "./provider-ui.tsx";

export type ModelTab = "overview" | "prices" | "source";
export function ProviderModelPage({
  providerId,
  modelId,
  tab,
}: {
  providerId: string;
  modelId: string;
  tab: ModelTab;
}) {
  const query = useProviders();
  const provider = query.data?.find((p) => p.id === providerId);
  const model = provider?.modelDetails?.find((m) => m.id === modelId);
  const prices = useQuery({
    queryKey: ["prices", providerId],
    queryFn: () => usageApi.prices(providerId),
  });
  const [editing, setEditing] = useState(false);
  const client = useQueryClient();
  const { test } = useProviderActions();
  const verify = useMutation({
    mutationFn: () => providersApi.verifyModel(providerId, modelId),
    onSuccess: () => client.invalidateQueries({ queryKey: ["providers"] }),
  });
  const check = verify.data ?? provider?.modelChecks?.find((c) => c.model === modelId);
  if (query.isPending) return <p role="status">正在读取模型…</p>;
  if (!provider)
    return (
      <p role="alert">
        {query.error?.message ?? "找不到这个服务商"}{" "}
        <Link to="/settings/providers" className="text-primary">
          回到模型配置
        </Link>
      </p>
    );
  const source =
    model?.source === "manual"
      ? "手动配置"
      : model?.source === "official"
        ? "官方文档"
        : "厂商模型列表";
  const editModel: ProviderModel = model ?? { id: modelId, source: "manual", checkedAt: 0 };
  return (
    <div className="flex flex-col gap-4">
      <ProviderBreadcrumb provider={provider} model={modelId} />
      <PageHeading title={model?.name || modelId} description={`${modelId} · ${provider.name}`} />
      <nav className="flex gap-2 border-b border-border" aria-label="模型详情">
        {(
          [
            ["overview", "概览"],
            ["prices", "价格"],
            ["source", "来源与验证"],
          ] as const
        ).map(([value, label]) => (
          <Link
            key={value}
            to="/settings/providers/$providerId/models/$modelId"
            params={{ providerId, modelId }}
            search={{ tab: value }}
            replace
            aria-current={tab === value ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2.5 no-underline ${tab === value ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "overview" && (
        <>
          <section className={panelClass}>
            <h2 className="m-0 text-lg font-medium">上下文与输出</h2>
            <dl className="m-0 divide-y divide-border">
              <DetailRow label="上下文长度">{tokenDetail(model?.contextWindow)}</DetailRow>
              <DetailRow label="单次最大输出">{tokenDetail(model?.maxOutputTokens)}</DetailRow>
            </dl>
            <p className="m-0 text-xs text-muted-foreground">
              上下文还包括对话历史、系统提示和工具定义。
            </p>
          </section>
          <section className={panelClass}>
            <h2 className="m-0 text-lg font-medium">模型能力</h2>
            <dl className="m-0 divide-y divide-border">
              <DetailRow label="工具调用">
                <Capability value={model?.toolCalling} />
              </DetailRow>
              <DetailRow label="推理">
                <Capability value={model?.reasoning} />
                {model?.reasoning === true && model.reasoningEfforts?.length
                  ? ` · ${model.reasoningEfforts.join(" / ")}${model.defaultEffort ? `，默认 ${model.defaultEffort}` : ""}`
                  : ""}
              </DetailRow>
              <DetailRow label="视觉理解">
                <Capability value={model?.vision} />
              </DetailRow>
              <DetailRow label="JSON 输出">
                <Capability value={model?.jsonOutput} />
              </DetailRow>
              <DetailRow label="音频输入">
                <Capability value={modality(model, "audio")} />
              </DetailRow>
              <DetailRow label="视频输入">
                <Capability value={modality(model, "video")} />
              </DetailRow>
            </dl>
          </section>
          <p className="m-0 text-xs text-muted-foreground">
            能力描述来自模型资料，当前渠道是否可用，请查看「来源与验证」。
          </p>
        </>
      )}
      {tab === "prices" &&
        (prices.isPending ? (
          <p role="status">正在读取价格…</p>
        ) : prices.error ? (
          <p role="alert" className="text-status-failed">
            {prices.error.message}{" "}
            <Button variant="outline" onClick={() => prices.refetch()} type="button">
              重试
            </Button>
          </p>
        ) : (
          <ModelPricePanel
            provider={provider}
            modelId={modelId}
            price={prices.data?.prices.find((p) => p.model === modelId)}
          />
        ))}
      {tab === "source" && (
        <>
          <section className={panelClass}>
            <h2 className="m-0 text-lg font-medium">模型资料</h2>
            <dl className="m-0">
              <DetailRow label="来源">
                {model ? (
                  model.sourceUrl ? (
                    <a
                      href={model.sourceUrl}
                      className="text-primary"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {source}
                    </a>
                  ) : (
                    source
                  )
                ) : (
                  "未知"
                )}
              </DetailRow>
              <DetailRow label="更新时间">
                {model?.checkedAt
                  ? model.source === "official"
                    ? `${new Date(model.checkedAt).toLocaleDateString("zh-CN")}（资料查阅日期）`
                    : new Date(model.checkedAt).toLocaleString("zh-CN")
                  : "尚未获取"}
              </DetailRow>
              <DetailRow label="覆盖状态">
                {model?.overridden || model?.source === "manual"
                  ? "已手动配置，刷新时保留"
                  : "无手动覆盖"}
              </DetailRow>
            </dl>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                onClick={() => test.mutate(providerId)}
                disabled={test.isPending}
                type="button"
              >
                {test.isPending && <Spinner data-icon="inline-start" />}
                刷新资料
              </Button>
              <Button variant="ghost" onClick={() => setEditing(true)} type="button">
                编辑资料
              </Button>
            </div>
            {test.error && (
              <p role="alert" className="m-0 text-status-failed">
                {test.error.message}
              </p>
            )}
            {test.data?.result.ok === false && (
              <p role="alert" className="m-0 text-status-failed">
                {test.data.result.detail}
              </p>
            )}
          </section>
          <section className={panelClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-lg font-medium">当前渠道</h2>
              <Button
                variant="outline"
                onClick={() => verify.mutate()}
                disabled={verify.isPending || !provider.models.includes(modelId)}
                type="button"
              >
                {verify.isPending && <Spinner data-icon="inline-start" />}
                验证模型
              </Button>
            </div>
            <p className="m-0 text-sm text-muted-foreground">
              {provider.name} · {provider.baseUrl ?? "官方接口"}
            </p>
            <dl className="m-0">
              <DetailRow label="文本生成">
                <span
                  className={
                    check?.text === "passed"
                      ? "text-status-done"
                      : check?.text === "failed"
                        ? "text-status-failed"
                        : "text-muted-foreground"
                  }
                >
                  {check?.text === "passed"
                    ? "已通过"
                    : check?.text === "failed"
                      ? "失败"
                      : "未验证"}
                </span>
              </DetailRow>
              <DetailRow label="工具调用">未验证</DetailRow>
              <DetailRow label="视觉理解">未验证</DetailRow>
            </dl>
            {check && (
              <p role="status" className="m-0 text-xs text-muted-foreground">
                最近验证：{new Date(check.checkedAt).toLocaleString("zh-CN")}
                {check.error ? ` · ${check.error}` : ""}
              </p>
            )}
            {verify.error && (
              <p role="alert" className="m-0 text-status-failed">
                {verify.error.message}
              </p>
            )}
            <p className="m-0 text-xs text-muted-foreground">
              验证仅发起一次简短文本调用，可能产生少量费用；不会验证工具或视觉能力。
            </p>
          </section>
        </>
      )}
      {editing && (
        <ProviderModelForm
          providerId={providerId}
          model={editModel}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}
function tokenDetail(n: number | null | undefined) {
  return n ? `${formatTokens(n)} · ${n.toLocaleString("zh-CN")} tokens` : "未知";
}
function modality(model: ProviderModel | undefined, type: string) {
  return model?.inputModalities ? model.inputModalities.includes(type) : undefined;
}
