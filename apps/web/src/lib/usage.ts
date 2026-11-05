import type { UsageRow } from "@sololab/protocol";

export function usageRange(period: "today" | "week" | "month", now = new Date()) {
  const local = new Date(now.getTime() + 8 * 3_600_000);
  const to = local.toISOString().slice(0, 10);
  if (period === "week") local.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7));
  if (period === "month") local.setUTCDate(1);
  return { from: local.toISOString().slice(0, 10), to };
}
export function summarizeUsage(rows: UsageRow[]) {
  const total = {
    input: 0,
    output: 0,
    tokens: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
    calls: 0,
    missing: 0,
    missingDetails: 0,
    estimated: 0,
    unpriced: 0,
  };
  const money = new Map<string, number>(),
    days = new Map<string, number>();
  for (const row of rows) {
    total.input += row.inputTokens;
    total.output += row.outputTokens;
    total.tokens += row.totalTokens;
    total.cacheRead += row.cacheReadTokens;
    total.cacheWrite += row.cacheWriteTokens;
    total.reasoning += row.reasoningTokens;
    total.calls += row.calls;
    total.missing += row.missingUsage;
    total.missingDetails += row.missingDetails;
    total.estimated += row.estimated;
    total.unpriced += row.unpriced;
    if (row.currency && row.calls > row.unpriced)
      money.set(row.currency, (money.get(row.currency) ?? 0) + row.costNanos);
    days.set(row.day, (days.get(row.day) ?? 0) + row.totalTokens);
  }
  return {
    total,
    money: [...money].map(([currency, nanos]) => ({ currency, nanos })),
    days: [...days]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, tokens]) => ({ day, tokens })),
  };
}
export function formatCost(nanos: number, currency: string): string {
  if (nanos > 0 && nanos < 1000) return `${currency} <0.000001`;
  return `${currency} ${(nanos / 1e9).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
}

export function dailyTrend(from: string, to: string, days: { day: string; tokens: number }[]) {
  const values = new Map(days.map((d) => [d.day, d.tokens]));
  const result: { day: string; tokens: number }[] = [];
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    result.push({ day, tokens: values.get(day) ?? 0 });
  }
  return result;
}
