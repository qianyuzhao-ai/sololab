import type { ProviderView } from "@sololab/protocol";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Select } from "../../components/select.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table.tsx";
import { usageApi } from "../../lib/api.ts";
import { useProviderActions } from "../../lib/use-providers.ts";
import { ProviderModelForm } from "./provider-model-form.tsx";
import { formatTokens, panelClass } from "./provider-ui.tsx";

export function ProviderModelsList({ provider }: { provider: ProviderView }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const { test, update } = useProviderActions();
  const prices = useQuery({
    queryKey: ["prices", provider.id],
    queryFn: () => usageApi.prices(provider.id),
  });
  const models = provider.models.filter((id) =>
    `${id} ${provider.modelDetails?.find((m) => m.id === id)?.name ?? ""}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(models.length / 50));
  const currentPage = Math.min(page, pages - 1);
  const visibleModels = models.slice(currentPage * 50, (currentPage + 1) * 50);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <TextField
            label="搜索模型"
            aria-label="搜索模型"
            placeholder="搜索名称或模型 ID"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            className="[&>label]:sr-only"
          />
        </div>
        <Button
          variant="outline"
          onClick={() => test.mutate(provider.id)}
          disabled={test.isPending}
          type="button"
        >
          {test.isPending && <Spinner data-icon="inline-start" />}
          刷新列表
        </Button>
        {provider.kind === "openai_compatible" && (
          <Button onClick={() => setAdding(true)} type="button">
            添加模型
          </Button>
        )}
      </div>
      {test.error && (
        <p role="alert" className="m-0 text-sm text-status-failed">
          {test.error.message}
        </p>
      )}
      {test.data?.result.ok === false && (
        <p role="alert" className="m-0 text-sm text-status-failed">
          {test.data.result.detail}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg bg-muted">
        <Table className="min-w-180 caption-top border-collapse text-left">
          <TableCaption className="sr-only">模型参数与价格比较</TableCaption>
          <TableHeader className="[&_tr]:border-b-0 text-xs text-muted-foreground">
            <TableRow className="border-0 hover:bg-transparent">
              {["模型 / ID", "能力", "上下文", "最大输出", "价格 / 百万 token"].map((h) => (
                <TableHead
                  scope="col"
                  key={h}
                  className="h-auto whitespace-normal text-muted-foreground px-4 py-3 font-normal"
                >
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody className="[&_tr:last-child]:border-t">
            {visibleModels.map((id) => {
              const model = provider.modelDetails?.find((m) => m.id === id),
                price = prices.data?.prices.find((p) => p.model === id);
              const capabilities = [
                model?.toolCalling === true ? "工具" : null,
                model?.reasoning === true ? "推理" : null,
                model?.vision === true ? "视觉" : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <TableRow key={id} className="border-t border-b-0 border-border hover:bg-accent">
                  <TableCell className="whitespace-normal max-w-64 px-4 py-4">
                    <Link
                      to="/settings/providers/$providerId/models/$modelId"
                      params={{ providerId: provider.id, modelId: id }}
                      search={{ tab: "overview" }}
                      className="flex flex-col gap-1 no-underline"
                    >
                      <span className="break-words text-base">{model?.name || id}</span>
                      <span className="break-all text-xs text-muted-foreground">{id}</span>
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-normal px-4 py-4 text-xs text-muted-foreground">
                    {capabilities || "能力未知"}
                  </TableCell>
                  <TableCell className="whitespace-normal px-4 py-4 text-sm tabular-nums">
                    {formatTokens(model?.contextWindow)}
                  </TableCell>
                  <TableCell className="whitespace-normal px-4 py-4 text-sm tabular-nums">
                    {formatTokens(model?.maxOutputTokens)}
                  </TableCell>
                  <TableCell className="whitespace-normal px-4 py-4 text-xs text-muted-foreground tabular-nums">
                    {price ? (
                      <>
                        <div>
                          {price.currency} · 输入 {price.input}
                        </div>
                        <div>输出 {price.output}</div>
                      </>
                    ) : prices.isPending ? (
                      "加载中…"
                    ) : (
                      "价格未知"
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {!models.length && (
          <p role="status" className="m-0 p-6 text-center text-muted-foreground">
            {search
              ? "没有匹配的模型"
              : provider.models.length
                ? "没有匹配的模型"
                : "还没有模型，请刷新列表或添加自定义模型。"}
          </p>
        )}
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <span className="text-muted-foreground">
            第 {currentPage + 1} / {pages} 页 · {models.length} 个模型
          </span>
          <Button
            variant="outline"
            onClick={() => setPage(currentPage - 1)}
            disabled={currentPage === 0}
            type="button"
          >
            上一页
          </Button>
          <Button
            variant="outline"
            onClick={() => setPage(currentPage + 1)}
            disabled={currentPage === pages - 1}
            type="button"
          >
            下一页
          </Button>
        </div>
      )}
      {prices.error && (
        <p role="alert" className="m-0 text-sm text-status-failed">
          价格加载失败：{prices.error.message}{" "}
          <Button
            type="button"
            variant="link"
            className="h-auto p-0"
            onClick={() => prices.refetch()}
          >
            重试
          </Button>
        </p>
      )}
      <p className="m-0 text-sm text-muted-foreground">
        能力未知的模型仍可配置。打开模型详情，查看来源或手动补充。
      </p>
      <section className={`${panelClass} flex-row items-center justify-between`}>
        <span>默认模型</span>
        <Select
          label="默认模型"
          className="max-w-64 [&>label]:sr-only"
          value={provider.defaultModel ?? ""}
          disabled={update.isPending}
          options={provider.models.map((value) => ({ value, label: value }))}
          onChange={(e) =>
            update.mutate({ id: provider.id, body: { defaultModel: e.target.value } })
          }
        />
      </section>
      {update.error && (
        <p role="alert" className="m-0 text-status-failed">
          {update.error.message}
        </p>
      )}
      {adding && <ProviderModelForm providerId={provider.id} onClose={() => setAdding(false)} />}
    </div>
  );
}
