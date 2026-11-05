import type { Sql } from "../providers/store.ts";

export function migrateUsage(sql: Sql, now: number): void {
  sql`CREATE TABLE IF NOT EXISTS usage_meta (id INTEGER PRIMARY KEY CHECK (id=1), since INTEGER NOT NULL)`;
  sql`INSERT OR IGNORE INTO usage_meta (id,since) VALUES (1,${now})`;
  sql`CREATE TABLE IF NOT EXISTS model_prices (provider_id TEXT NOT NULL, model TEXT NOT NULL, price_json TEXT NOT NULL, PRIMARY KEY(provider_id,model))`;
  sql`CREATE TABLE IF NOT EXISTS agent_budgets (agent_id TEXT PRIMARY KEY, budget_json TEXT NOT NULL)`;
  sql`CREATE TABLE IF NOT EXISTS usage_records (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, task_id TEXT, day TEXT NOT NULL,
    record_json TEXT NOT NULL, total_tokens INTEGER, cost_nanos INTEGER, currency TEXT
  )`;
  sql`CREATE INDEX IF NOT EXISTS usage_records_agent_day ON usage_records(agent_id,day)`;
  sql`CREATE INDEX IF NOT EXISTS usage_records_task ON usage_records(task_id)`;
  sql`CREATE TABLE IF NOT EXISTS usage_daily (
    day TEXT NOT NULL, agent_id TEXT NOT NULL, agent_name TEXT NOT NULL,
    provider_id TEXT NOT NULL, provider_name TEXT NOT NULL, model TEXT NOT NULL, currency TEXT NOT NULL,
    input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL, total_tokens INTEGER NOT NULL,
    cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, reasoning INTEGER NOT NULL,
    calls INTEGER NOT NULL, missing_usage INTEGER NOT NULL, missing_details INTEGER NOT NULL,
    unpriced INTEGER NOT NULL, cost_nanos INTEGER NOT NULL,
    PRIMARY KEY(day,agent_id,provider_id,model,currency)
  )`;
  // 后加的列：用量是估算的调用次数。老表没有就补上。
  const columns = sql<{ name: string }>`PRAGMA table_info(usage_daily)`;
  if (!columns.some((c) => c.name === "estimated")) {
    sql`ALTER TABLE usage_daily ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0`;
  }
}
