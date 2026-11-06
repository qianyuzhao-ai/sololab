import type { ModelPrice, ProviderView, SaveModelPrice } from "@sololab/protocol";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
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
import { usageApi } from "../../lib/api.ts";
import { PriceForm } from "./prices-page.tsx";
import { DetailRow, panelClass } from "./provider-ui.tsx";

export function ModelPricePanel({
  provider,
  modelId,
  price,
}: {
  provider: ProviderView;
  modelId: string;
  price?: ModelPrice;
}) {
  const [editing, setEditing] = useState(false);
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["prices", provider.id] });
  const save = useMutation({
    mutationFn: (p: SaveModelPrice) => usageApi.savePrice(provider.id, p),
    onSuccess: async () => {
      await refresh();
      setEditing(false);
    },
  });
  const reset = useMutation({
    mutationFn: () => usageApi.resetPrice(provider.id, modelId),
    onSuccess: async () => {
      await refresh();
      setEditing(false);
    },
  });
  const official =
    provider.kind === "deepseek" && price?.source.startsWith("https://api-docs.deepseek.com/");
  return (
    <>
      <section className={panelClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-lg font-medium">
            {official ? "官方价格 · 高峰与低谷" : "输入与输出"}
          </h2>
          <Button
            variant="outline"
            onClick={() => {
              save.reset();
              reset.reset();
              setEditing(true);
            }}
            type="button"
          >
            编辑单价
          </Button>
        </div>
        <p className="m-0 text-sm text-muted-foreground">
          {price?.currency ?? "币种未知"} / 百万 token
        </p>
        {official && price ? (
          <Table className="caption-top text-left text-sm tabular-nums">
            <TableCaption className="sr-only">高峰与低谷价格</TableCaption>
            <TableHeader className="[&_tr]:border-b-0 text-muted-foreground">
              <TableRow className="border-0 hover:bg-transparent">
                <TableHead
                  scope="col"
                  className="h-auto whitespace-normal px-0 text-muted-foreground py-2 font-normal"
                >
                  计费项目
                </TableHead>
                <TableHead
                  scope="col"
                  className="h-auto whitespace-normal px-0 text-muted-foreground py-2 font-normal"
                >
                  高峰
                </TableHead>
                <TableHead
                  scope="col"
                  className="h-auto whitespace-normal px-0 text-muted-foreground py-2 font-normal"
                >
                  低谷
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="[&_tr:last-child]:border-t">
              {[
                ["输入 · 缓存未命中", price.input],
                ["输入 · 缓存命中", price.cacheRead],
                ["输出", price.output],
              ].map(([label, value]) => (
                <TableRow
                  key={label}
                  className="border-t border-b-0 border-border hover:bg-transparent"
                >
                  <TableHead scope="row" className="h-auto whitespace-normal px-0 py-3 font-normal">
                    {label}
                  </TableHead>
                  <TableCell className="whitespace-normal px-0 py-3">
                    {typeof value === "number" ? `$${value}` : "未提供"}
                  </TableCell>
                  <TableCell className="whitespace-normal px-0 py-3">
                    {typeof value === "number" ? `$${value / 2}` : "未提供"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <dl className="m-0 divide-y divide-border">
            {[
              ["输入", price?.input],
              ["输出", price?.output],
              ["缓存读取", price?.cacheRead],
              ["缓存写入", price?.cacheWrite],
            ].map(([label, value]) => (
              <DetailRow key={label} label={String(label)}>
                {typeof value === "number"
                  ? value.toLocaleString("zh-CN", { maximumFractionDigits: 8 })
                  : "未提供"}
              </DetailRow>
            ))}
          </dl>
        )}
      </section>
      {official && (
        <section className={panelClass}>
          <h2 className="m-0 text-lg font-medium">高峰时段（上海时间）</h2>
          <p className="m-0 text-sm text-muted-foreground">
            工作日 09:00–12:00、14:00–18:00；中国法定节假日除外。其余时段均为低谷。
          </p>
          <p className="m-0 text-xs text-muted-foreground">
            费用统计沿用高峰价保守估算，低谷实际账单可能更低。
          </p>
        </section>
      )}
      {price?.longContext && (
        <section className={panelClass}>
          <h2 className="m-0 text-lg">长上下文分档</h2>
          <p className="m-0 text-sm">
            超过 {price.longContext.above.toLocaleString("zh-CN")} token：输入{" "}
            {price.longContext.input}，输出 {price.longContext.output}，缓存读取{" "}
            {price.longContext.cacheRead ?? "未提供"}。
          </p>
        </section>
      )}
      <p className="m-0 text-xs text-muted-foreground">
        价格来源：
        {price?.source === "manual" ? (
          "手动配置"
        ) : price ? (
          <a href={price.source} target="_blank" rel="noreferrer" className="text-primary">
            官方价目表
          </a>
        ) : (
          "未知"
        )}
        {price ? ` · 查阅于 ${price.checkedAt}` : ""}。未提供价格不代表免费，费用以服务商账单为准。
      </p>
      <Dialog open={editing} title="编辑模型单价" onOpenChange={setEditing}>
        {editing && (
          <PriceForm
            model={modelId}
            price={price}
            saving={save.isPending || reset.isPending}
            onSave={(p) => save.mutate(p)}
            onReset={() => reset.mutate()}
            onChange={() => {
              save.reset();
              reset.reset();
            }}
          />
        )}
        {(save.error || reset.error) && (
          <p role="alert" className="m-0 text-status-failed">
            {save.error?.message ?? reset.error?.message}
          </p>
        )}
      </Dialog>
    </>
  );
}
