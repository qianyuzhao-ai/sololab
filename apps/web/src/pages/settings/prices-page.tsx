import { Currency, type ModelPrice, SaveModelPrice } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Select } from "../../components/select.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { providersApi, usageApi } from "../../lib/api.ts";

export function PricesPage({ providerId }: { providerId: string }) {
  const query = useQuery({
    queryKey: ["prices", providerId],
    queryFn: () => usageApi.prices(providerId),
  });
  const { data: providers } = useQuery({ queryKey: ["providers"], queryFn: providersApi.list });
  const provider = providers?.find((p) => p.id === providerId);
  const [model, setModel] = useState("");
  const listId = useId();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (price: SaveModelPrice) => usageApi.savePrice(providerId, price),
    onSuccess: () => client.invalidateQueries({ queryKey: ["prices", providerId] }),
  });
  const reset = useMutation({
    mutationFn: (model: string) => usageApi.resetPrice(providerId, model),
    onSuccess: () => client.invalidateQueries({ queryKey: ["prices", providerId] }),
  });
  const current = query.data?.prices.find((p) => p.model === model.trim());
  const models = [
    ...new Set([...(provider?.models ?? []), ...(query.data?.prices.map((p) => p.model) ?? [])]),
  ].sort();
  return (
    <div className="flex flex-col gap-5">
      <Link to="/settings/providers" className="self-start text-sm text-primary">
        ← 模型 Provider
      </Link>
      <header>
        <h1 className="m-0 text-2xl font-semibold">{provider?.name ?? "Provider"} · 模型单价</h1>
        <p className="mt-2 mb-0 text-muted-foreground">
          每百万 token 的价格。修改只影响后续调用，已记录的费用保持原价。
        </p>
      </header>
      {query.isPending && <p role="status">正在读取价格…</p>}
      {query.error && (
        <div role="alert">
          {query.error.message}{" "}
          <Button variant="outline" onClick={() => query.refetch()} type="button">
            重试
          </Button>
        </div>
      )}
      {query.data && (
        <>
          <TextField
            label="选择或输入模型名称"
            list={listId}
            value={model}
            placeholder={provider?.defaultModel ?? "输入模型完整名称"}
            onChange={(e) => {
              setModel(e.target.value);
              save.reset();
              reset.reset();
            }}
          />
          <datalist id={listId}>
            {models.map((m) => (
              <option value={m} key={m} />
            ))}
          </datalist>
          {model.trim() && (
            <PriceForm
              key={`${model}:${JSON.stringify(current)}`}
              model={model.trim()}
              price={current}
              saving={save.isPending || reset.isPending}
              onSave={(p) => {
                reset.reset();
                save.mutate(p);
              }}
              onReset={() => {
                save.reset();
                reset.mutate(model.trim());
              }}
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
          {(save.isSuccess || reset.isSuccess) && (
            <p role="status" className="m-0 text-status-done">
              {save.isSuccess ? "价格已保存" : "已恢复默认价格；没有官方价格的模型会显示未定价"}
            </p>
          )}
          <section className="flex flex-col gap-3" aria-label="当前模型价格">
            <h2 className="m-0 text-lg font-semibold">当前价格</h2>
            {query.data.prices.length === 0 ? (
              <p className="m-0 text-muted-foreground">
                还没有单价。用量照常统计，费用显示未计价。
              </p>
            ) : (
              query.data.prices.map((p) => (
                <div key={p.model} className="flex flex-col gap-2 rounded-lg bg-muted p-4">
                  <div className="flex items-start justify-between gap-3">
                    <span className="break-all font-semibold">{p.model}</span>
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto shrink-0 p-0"
                      onClick={() => {
                        setModel(p.model);
                        save.reset();
                        reset.reset();
                      }}
                    >
                      编辑单价
                    </Button>
                  </div>
                  <p className="m-0 text-sm tabular-nums">
                    {p.currency} / 百万 token · 输入 {p.input} · 输出 {p.output} · 缓存读取{" "}
                    {p.cacheRead ?? "按输入价"} · 缓存写入 {p.cacheWrite ?? "按输入价"}
                  </p>
                  <p className="m-0 text-xs text-muted-foreground">
                    {p.note}{" "}
                    {p.source === "manual" ? (
                      "自定义"
                    ) : (
                      <a href={p.source} target="_blank" rel="noreferrer" className="text-primary">
                        官方来源
                      </a>
                    )}{" "}
                    · {p.checkedAt}
                  </p>
                </div>
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function PriceForm({
  model,
  price,
  saving,
  onSave,
  onReset,
  onChange,
}: {
  model: string;
  price?: ModelPrice;
  saving: boolean;
  onSave: (price: SaveModelPrice) => void;
  onReset: () => void;
  onChange: () => void;
}) {
  const [draft, setDraft] = useState({
    currency: price?.currency ?? "USD",
    input: price?.input.toString() ?? "",
    output: price?.output.toString() ?? "",
    cacheRead: price?.cacheRead?.toString() ?? "",
    cacheWrite: price?.cacheWrite?.toString() ?? "",
  });
  const [error, setError] = useState("");
  return (
    <form
      onChange={() => {
        setError("");
        onChange();
      }}
      className="flex flex-col gap-3 rounded-lg border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const n = (v: string) => (v.trim() === "" ? null : Number(v));
        const parsed = SaveModelPrice.safeParse({
          model,
          currency: draft.currency,
          input: n(draft.input),
          output: n(draft.output),
          cacheRead: n(draft.cacheRead),
          cacheWrite: n(draft.cacheWrite),
        });
        if (!parsed.success) {
          setError("请输入非负单价，输入和输出单价必填。");
          return;
        }
        setError("");
        onSave(parsed.data);
      }}
    >
      <fieldset disabled={saving} className="m-0 grid min-w-0 gap-3 border-0 p-0 md:grid-cols-2">
        <Select
          label="计价币种"
          options={[
            { value: "USD", label: "USD 美元" },
            { value: "CNY", label: "CNY 人民币" },
          ]}
          value={draft.currency}
          onChange={(e) => setDraft((d) => ({ ...d, currency: Currency.parse(e.target.value) }))}
        />
        {(
          [
            ["input", "输入单价"],
            ["output", "输出单价"],
            ["cacheRead", "缓存读取单价"],
            ["cacheWrite", "缓存写入单价"],
          ] as const
        ).map(([key, label]) => (
          <TextField
            key={key}
            label={label}
            type="number"
            min="0"
            step="any"
            required={key === "input" || key === "output"}
            placeholder={
              key === "cacheRead" || key === "cacheWrite" ? "留空按输入单价" : "每百万 token"
            }
            value={draft[key]}
            onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
          />
        ))}
      </fieldset>
      {price?.longContext && (
        <p className="m-0 text-xs text-muted-foreground">
          保存自定义单价后，将使用统一价格替代官方长上下文分档。
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-status-failed">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="submit" disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          保存单价
        </Button>
        {price?.source === "manual" && (
          <Button variant="outline" onClick={onReset} disabled={saving} type="button">
            恢复默认
          </Button>
        )}
      </div>
    </form>
  );
}
