import type { AgentBudget, BudgetLimit, BudgetUsage, ModelPrice } from "@sololab/protocol";

export function budgetReason(
  budget: AgentBudget,
  month: BudgetUsage,
  task: BudgetUsage | null,
  price: ModelPrice | null,
  afterCall = false,
): string | null {
  for (const [label, limit, spent] of [
    ["Agent 本月", budget.month, month],
    ["本任务", budget.task, task],
  ] as const) {
    if (!spent) continue;
    const reason = limitReason(label, limit, spent, price, afterCall);
    if (reason) return reason;
  }
  return null;
}
function limitReason(
  label: string,
  limit: BudgetLimit,
  spent: BudgetUsage,
  price: ModelPrice | null,
  afterCall: boolean,
): string | null {
  if (limit.tokens !== null) {
    if (spent.missingUsage) return `${label}有调用未返回 token 用量，无法核对已启用的 token 预算`;
    if (afterCall ? spent.tokens > limit.tokens : spent.tokens >= limit.tokens)
      return `${label}已达到 token 上限（${spent.tokens.toLocaleString("zh-CN")} / ${limit.tokens.toLocaleString("zh-CN")}）`;
  }
  if (limit.amount !== null) {
    if (!price) return `${label}已启用金额预算，但当前模型没有单价，请先填写价格`;
    if (price.currency !== limit.currency)
      return `${label}预算是 ${limit.currency}，当前模型价格是 ${price.currency}，请统一币种或改用 token 上限`;
    if (spent.unpriced) return `${label}有调用无法计价，不能核对已启用的金额预算`;
    const used = spent.amounts.find((a) => a.currency === limit.currency)?.nanos ?? 0;
    if (afterCall ? used > Math.round(limit.amount * 1e9) : used >= Math.round(limit.amount * 1e9))
      return `${label}已达到 ${limit.currency} 金额上限（${(used / 1e9).toFixed(6)} / ${limit.amount}）`;
  }
  return null;
}
