import { AgentBudget, ModelPrice, type ProviderKind, type SaveModelPrice } from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";
import { usageDay } from "./metrics.ts";
import { officialPrices } from "./pricing.ts";

export class UsageSettings {
  private readonly sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
  }
  prices(providerId: string, kind: ProviderKind): ModelPrice[] {
    const prices = new Map(officialPrices(kind).map((p) => [p.model, p]));
    for (const row of this.sql<{
      price_json: string;
    }>`SELECT price_json FROM model_prices WHERE provider_id=${providerId}`) {
      const p = ModelPrice.parse(JSON.parse(row.price_json));
      prices.set(p.model, p);
    }
    return [...prices.values()];
  }
  savePrice(providerId: string, input: SaveModelPrice, at: number): ModelPrice {
    const price: ModelPrice = {
      ...input,
      source: "manual",
      checkedAt: usageDay(at),
      note: "用户填写的单价",
    };
    this
      .sql`INSERT INTO model_prices (provider_id,model,price_json) VALUES (${providerId},${input.model},${JSON.stringify(price)})
      ON CONFLICT(provider_id,model) DO UPDATE SET price_json=excluded.price_json`;
    return price;
  }
  resetPrice(providerId: string, model: string): void {
    this.sql`DELETE FROM model_prices WHERE provider_id=${providerId} AND model=${model}`;
  }
  budget(agentId: string): AgentBudget {
    const row = this.sql<{
      budget_json: string;
    }>`SELECT budget_json FROM agent_budgets WHERE agent_id=${agentId}`[0];
    return row
      ? AgentBudget.parse(JSON.parse(row.budget_json))
      : {
          task: { tokens: null, amount: null, currency: "USD" },
          month: { tokens: null, amount: null, currency: "USD" },
        };
  }
  saveBudget(agentId: string, budget: AgentBudget): void {
    this
      .sql`INSERT INTO agent_budgets (agent_id,budget_json) VALUES (${agentId},${JSON.stringify(budget)})
      ON CONFLICT(agent_id) DO UPDATE SET budget_json=excluded.budget_json`;
  }
}
