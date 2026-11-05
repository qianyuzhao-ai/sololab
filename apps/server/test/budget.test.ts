import type { AgentBudget, BudgetUsage } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import { budgetReason } from "../src/usage/budget.ts";
import { officialPrices } from "../src/usage/pricing.ts";

const unlimited: AgentBudget = {
  task: { tokens: null, amount: null, currency: "USD" },
  month: { tokens: null, amount: null, currency: "USD" },
};
const spent: BudgetUsage = {
  tokens: 100,
  amounts: [{ currency: "USD", nanos: 100_000_000 }],
  missingUsage: 0,
  unpriced: 0,
};
const price = officialPrices("deepseek")[0] ?? null;
describe("预算规则", () => {
  it("本次调用恰好用完上限可完成，但不再允许发起下一次", () => {
    const budget = { ...unlimited, task: { ...unlimited.task, tokens: 100 } };
    expect(budgetReason(budget, spent, spent, price, true)).toBeNull();
    expect(budgetReason(budget, spent, spent, price)).toContain("上限");
  });
  it("默认关闭，即使用量或价格未知也不限制统计和调用", () => {
    expect(
      budgetReason(unlimited, { ...spent, unpriced: 1, missingUsage: 1 }, spent, null),
    ).toBeNull();
  });
  it("单任务和月度分别生效；零上限禁止新调用", () => {
    expect(
      budgetReason({ ...unlimited, task: { ...unlimited.task, tokens: 100 } }, spent, spent, price),
    ).toContain("本任务");
    expect(
      budgetReason(
        { ...unlimited, month: { ...unlimited.month, tokens: 0 } },
        { ...spent, tokens: 0 },
        null,
        price,
      ),
    ).toContain("Agent 本月");
    expect(
      budgetReason({ ...unlimited, task: { ...unlimited.task, tokens: 0 } }, spent, null, price),
    ).toBeNull();
  });
  it("金额达到边界就拦截，不混加不同币种", () => {
    const budget = { ...unlimited, month: { ...unlimited.month, amount: 0.1 } };
    expect(budgetReason(budget, spent, null, price)).toContain("金额上限");
    expect(
      budgetReason({ ...budget, month: { ...budget.month, amount: 0.2 } }, spent, null, price),
    ).toBeNull();
    expect(
      budgetReason(budget, spent, null, price ? { ...price, currency: "CNY" } : null),
    ).toContain("统一币种");
  });
  it("启用金额预算但无法计价时明确阻止，不当作免费", () => {
    const budget = { ...unlimited, month: { ...unlimited.month, amount: 10 } };
    expect(budgetReason(budget, spent, null, null)).toContain("没有单价");
    expect(budgetReason(budget, { ...spent, unpriced: 1 }, null, price)).toContain("无法计价");
  });
});
