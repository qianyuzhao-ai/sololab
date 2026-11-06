import { AgentBudget, type BudgetResponse, Currency } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Select } from "../../components/select.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { usageApi } from "../../lib/api.ts";
import { formatCost } from "../../lib/usage.ts";

export function BudgetPanel({ agentId }: { agentId: string }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["budget", agentId],
    queryFn: () => usageApi.budget(agentId),
  });
  const save = useMutation({
    mutationFn: (budget: AgentBudget) => usageApi.saveBudget(agentId, budget),
    onSuccess: (data) => client.setQueryData(["budget", agentId], data),
  });
  if (query.isPending) return <p role="status">正在读取预算…</p>;
  if (!query.data)
    return (
      <div role="alert">
        预算加载失败{" "}
        <Button variant="outline" onClick={() => query.refetch()} type="button">
          重试
        </Button>
      </div>
    );
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border border-border p-4"
      aria-label="Agent 预算"
    >
      <h2 className="m-0 text-lg font-semibold">预算</h2>
      <p className="m-0 text-sm text-muted-foreground">
        留空没有上限，填写后启用；0 表示禁止新调用。是否设置预算都不影响用量统计。
      </p>
      <BudgetForm
        key={JSON.stringify(query.data.budget)}
        data={query.data}
        saving={save.isPending}
        save={(budget) => save.mutate(budget)}
        onChange={() => save.reset()}
      />
      {save.error && (
        <p className="m-0 text-status-failed" role="alert">
          {save.error.message}
        </p>
      )}
      {save.isSuccess && (
        <p className="m-0 text-sm text-status-done" role="status">
          预算已保存
        </p>
      )}
      <p className="m-0 text-xs text-muted-foreground">
        每次模型调用前后检查。正在执行的调用可能使实际用量超过上限；金额预算按估算费用判断，以厂商账单为准。
      </p>
    </section>
  );
}

function BudgetForm({
  data,
  saving,
  save,
  onChange,
}: {
  data: BudgetResponse;
  saving: boolean;
  save: (budget: AgentBudget) => void;
  onChange: () => void;
}) {
  const toDraft = (budget: AgentBudget) => ({
    task: {
      tokens: budget.task.tokens?.toString() ?? "",
      amount: budget.task.amount?.toString() ?? "",
      currency: budget.task.currency,
    },
    month: {
      tokens: budget.month.tokens?.toString() ?? "",
      amount: budget.month.amount?.toString() ?? "",
      currency: budget.month.currency,
    },
  });
  const [draft, setDraft] = useState(() => toDraft(data.budget));
  const [error, setError] = useState("");
  const update = (
    scope: "task" | "month",
    field: "tokens" | "amount" | "currency",
    value: string,
  ) => {
    setDraft((d) => ({
      ...d,
      [scope]: { ...d[scope], [field]: field === "currency" ? Currency.parse(value) : value },
    }));
    setError("");
    onChange();
  };
  const month = data.budget.month,
    amount = data.month.amounts.find((a) => a.currency === month.currency)?.nanos ?? 0;
  const percent = (used: number, limit: number) =>
    limit === 0 ? 100 : Math.round((used / limit) * 100);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const parse = (v: typeof draft.task) => ({
          tokens: v.tokens.trim() === "" ? null : Number(v.tokens),
          amount: v.amount.trim() === "" ? null : Number(v.amount),
          currency: v.currency,
        });
        const result = AgentBudget.safeParse({
          task: parse(draft.task),
          month: parse(draft.month),
        });
        if (!result.success) {
          setError("上限请填写非负数；token 必须是整数。");
          return;
        }
        save(result.data);
      }}
      className="flex flex-col gap-4"
    >
      <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
        {(["task", "month"] as const).map((scope) => (
          <div key={scope} className="flex flex-col gap-2">
            <h3 className="m-0 text-sm font-semibold">
              {scope === "task" ? "每个任务的上限" : "Agent 每月的上限"}
            </h3>
            <div className="grid gap-3 md:grid-cols-3">
              <TextField
                label={`${scope === "task" ? "单任务" : "本月"} token 上限`}
                type="number"
                min="0"
                step="1"
                placeholder="无限制"
                value={draft[scope].tokens}
                onChange={(e) => update(scope, "tokens", e.target.value)}
              />
              <TextField
                label={`${scope === "task" ? "单任务" : "本月"}金额上限`}
                type="number"
                min="0"
                step="any"
                placeholder="无限制"
                value={draft[scope].amount}
                onChange={(e) => update(scope, "amount", e.target.value)}
              />
              <Select
                label={`${scope === "task" ? "单任务" : "本月"}预算币种`}
                options={[
                  { value: "USD", label: "USD 美元" },
                  { value: "CNY", label: "CNY 人民币" },
                ]}
                value={draft[scope].currency}
                onChange={(e) => update(scope, "currency", e.target.value)}
              />
            </div>
          </div>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1 text-sm">
        <span>
          本月已知用量：{data.month.tokens.toLocaleString("zh-CN")} token
          {month.tokens !== null
            ? ` · 已用 ${percent(data.month.tokens, month.tokens)}%`
            : " · 未设 token 上限"}
        </span>
        {data.month.amounts.map((a) => (
          <span key={a.currency}>
            {formatCost(a.nanos, a.currency)}
            {month.amount !== null && a.currency === month.currency
              ? ` · 已用 ${percent(a.nanos / 1e9, month.amount)}%`
              : ""}
          </span>
        ))}
        {((month.tokens !== null && percent(data.month.tokens, month.tokens) >= 80) ||
          (month.amount !== null && percent(amount / 1e9, month.amount) >= 80)) && (
          <span className="text-status-waiting">已接近或达到预算上限</span>
        )}
        {(data.month.missingUsage > 0 || data.month.unpriced > 0) && (
          <span className="text-muted-foreground">
            部分调用用量或费用未知，启用对应预算后可能无法继续调用。
          </span>
        )}
      </div>
      {error && (
        <p className="m-0 text-status-failed" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="self-start" disabled={saving}>
        {saving && <Spinner data-icon="inline-start" />}
        保存预算
      </Button>
    </form>
  );
}
