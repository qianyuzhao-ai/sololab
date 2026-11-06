import { UsageQuery } from "@sololab/protocol";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Select } from "../../components/select.tsx";
import { TextField } from "../../components/text-field.tsx";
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
import { UsageTrend } from "../../components/usage-trend.tsx";
import { accountApi, providersApi, usageApi } from "../../lib/api.ts";
import { dailyTrend, formatCost, summarizeUsage, usageRange } from "../../lib/usage.ts";
import { BudgetPanel } from "./budget-panel.tsx";

export function UsagePage() {
  const [period, setPeriod] = useState("month"),
    [range, setRange] = useState(() => usageRange("month"));
  const [agentId, setAgent] = useState(""),
    [providerId, setProvider] = useState(""),
    [model, setModel] = useState("");
  const valid = UsageQuery.safeParse(range).success;
  const query = useQuery({
    queryKey: ["usage", range.from, range.to],
    queryFn: () => usageApi.report(range),
    enabled: valid,
  });
  const { data: agents = [] } = useQuery({ queryKey: ["agents"], queryFn: accountApi.agents });
  const { data: providers = [] } = useQuery({
    queryKey: ["providers"],
    queryFn: providersApi.list,
  });
  const all = query.data?.rows ?? [];
  const rows = all.filter(
    (r) =>
      (!agentId || r.agentId === agentId) &&
      (!providerId || r.providerId === providerId) &&
      (!model || r.model === model),
  );
  const summary = summarizeUsage(rows),
    t = summary.total;
  const agentOptions = new Map([
    ...all.map((r) => [r.agentId, r.agentName] as const),
    ...agents.map((a) => [a.id, a.name] as const),
  ]);
  const providerOptions = new Map([
    ...all.map((r) => [r.providerId, r.providerName] as const),
    ...providers.map((p) => [p.id, p.name] as const),
  ]);
  const models = [
    ...new Set([...all.map((r) => r.model), ...providers.flatMap((p) => p.models)]),
  ].sort();
  const options = (map: Map<string, string>) => [
    { value: "", label: "全部" },
    ...Array.from(map, ([value, label]) => ({ value, label })),
  ];
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header>
        <h1 className="m-0 text-2xl font-semibold">用量</h1>
        <p className="mt-2 mb-0 text-muted-foreground">查看模型调用和费用，按需设置预算。</p>
      </header>
      <div className="grid gap-3 md:grid-cols-3">
        <Select
          label="时间范围"
          value={period}
          options={[
            { value: "today", label: "今天" },
            { value: "week", label: "本周" },
            { value: "month", label: "本月" },
            { value: "custom", label: "自定义" },
          ]}
          onChange={(e) => {
            const p = e.target.value;
            setPeriod(p);
            if (p === "today" || p === "week" || p === "month") setRange(usageRange(p));
          }}
        />
        <TextField
          label="开始日期"
          type="date"
          value={range.from}
          onChange={(e) => {
            setPeriod("custom");
            setRange((r) => ({ ...r, from: e.target.value }));
          }}
        />
        <TextField
          label="结束日期"
          type="date"
          value={range.to}
          onChange={(e) => {
            setPeriod("custom");
            setRange((r) => ({ ...r, to: e.target.value }));
          }}
        />
        <Select
          label="Agent"
          value={agentId}
          options={options(agentOptions)}
          onChange={(e) => setAgent(e.target.value)}
        />
        <Select
          label="Provider"
          value={providerId}
          options={options(providerOptions)}
          onChange={(e) => {
            setProvider(e.target.value);
            setModel("");
          }}
        />
        <Select
          label="模型"
          value={model}
          options={[{ value: "", label: "全部" }, ...models.map((m) => ({ value: m, label: m }))]}
          onChange={(e) => setModel(e.target.value)}
        />
      </div>
      {!valid && (
        <p role="alert" className="m-0 text-status-failed">
          请选择有效的日期范围，最多一年。
        </p>
      )}
      {valid && query.isPending && <p role="status">正在读取用量…</p>}
      {query.error && (
        <div role="alert">
          读取用量失败：{query.error.message}{" "}
          <Button variant="outline" onClick={() => query.refetch()} type="button">
            重试
          </Button>
        </div>
      )}
      {valid && query.data && (
        <>
          <dl className="m-0 grid grid-cols-2 gap-4 rounded-lg bg-muted p-4 md:grid-cols-4">
            {[
              ["已知总 token", t.tokens],
              ["输入", t.input],
              ["输出", t.output],
              ["模型调用", t.calls],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="m-0 pt-1 text-lg font-semibold tabular-nums">
                  {Number(value).toLocaleString("zh-CN")}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-2">
            <p className="m-0 text-base">
              估算费用：
              {summary.money.length
                ? summary.money.map((a) => formatCost(a.nanos, a.currency)).join(" · ")
                : t.calls
                  ? "尚无可计价调用"
                  : "暂无调用"}
              {t.unpriced > 0 ? ` · ${t.unpriced} 次未计价` : ""}
            </p>
            <p className="m-0 text-sm text-muted-foreground">
              缓存读取 {t.cacheRead.toLocaleString("zh-CN")} · 缓存写入{" "}
              {t.cacheWrite.toLocaleString("zh-CN")} · 思考 {t.reasoning.toLocaleString("zh-CN")}{" "}
              token。缓存包含在输入中，思考包含在输出中。
            </p>
            {t.estimated > 0 && (
              <p className="m-0 text-xs text-status-waiting">
                其中 {t.estimated}{" "}
                次调用厂商没返回用量（比如回复被停止或中途出错），按字数估算，一般比实际偏多。
              </p>
            )}
            {(t.missing > 0 || t.missingDetails > 0) && (
              <p className="m-0 text-xs text-status-waiting">
                部分调用未返回完整用量或明细，以上只累计已知值。
              </p>
            )}
            <p className="m-0 text-xs text-muted-foreground">
              费用为估算值，以厂商账单为准。不同币种分别统计，不做汇率换算。
              <Link to="/settings/providers" className="text-primary">
                设置模型单价
              </Link>
            </p>
          </div>
          <UsageTrend days={t.calls ? dailyTrend(range.from, range.to, summary.days) : []} />
          {rows.length > 0 && (
            <div className="max-h-96 overflow-auto rounded-lg border border-border">
              <Table className="caption-top border-collapse text-left text-sm">
                <TableCaption className="mt-0 p-3 text-left font-semibold text-foreground">
                  每日明细
                </TableCaption>
                <TableHeader>
                  <TableRow className="border-b border-border text-muted-foreground hover:bg-transparent">
                    <TableHead
                      scope="col"
                      className="h-auto whitespace-normal text-muted-foreground p-3 font-normal"
                    >
                      日期
                    </TableHead>
                    <TableHead
                      scope="col"
                      className="h-auto whitespace-normal text-muted-foreground p-3 font-normal"
                    >
                      Agent / 模型
                    </TableHead>
                    <TableHead
                      scope="col"
                      className="h-auto whitespace-normal text-muted-foreground p-3 text-right font-normal"
                    >
                      已知 token
                    </TableHead>
                    <TableHead
                      scope="col"
                      className="h-auto whitespace-normal text-muted-foreground p-3 text-right font-normal"
                    >
                      估算费用
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow
                      key={[r.day, r.agentId, r.providerId, r.model, r.currency].join(":")}
                      className="border-b border-border hover:bg-transparent last:border-0"
                    >
                      <TableCell className="whitespace-nowrap p-3">{r.day}</TableCell>
                      <TableCell className="whitespace-normal p-3">
                        <span>{agentOptions.get(r.agentId) ?? r.agentName}</span>
                        <div className="text-xs text-muted-foreground">
                          {providerOptions.get(r.providerId) ?? r.providerName} · {r.model}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-normal p-3 text-right tabular-nums">
                        {r.totalTokens.toLocaleString("zh-CN")}
                        {r.missingUsage > 0 ? "（部分）" : ""}
                        {r.estimated > 0 ? "（含估算）" : ""}
                      </TableCell>
                      <TableCell className="whitespace-nowrap p-3 text-right tabular-nums">
                        {r.currency && r.calls > r.unpriced
                          ? formatCost(r.costNanos, r.currency)
                          : "未计价"}
                        {r.unpriced > 0 && r.calls > r.unpriced ? " + 未计价" : ""}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="m-0 text-xs text-muted-foreground">
            按上海时间统计。统计起点：
            {new Date(query.data.since).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
            。旧消息缺少当时的 Provider 信息，未追算历史费用。
          </p>
        </>
      )}
      {agentId && agents.some((a) => a.id === agentId) ? (
        <BudgetPanel key={agentId} agentId={agentId} />
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          选择一个现有 Agent，即可配置单任务和月度预算。默认均无上限。
        </p>
      )}
    </div>
  );
}
