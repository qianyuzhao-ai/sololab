import type { UsageMetrics, UsageRecord } from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";

export class UsageOutbox {
  private readonly sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql`CREATE TABLE IF NOT EXISTS usage_outbox (id TEXT PRIMARY KEY, record_json TEXT NOT NULL, ready INTEGER NOT NULL DEFAULT 0)`;
  }
  begin(record: UsageRecord): void {
    this
      .sql`INSERT INTO usage_outbox (id,record_json,ready) VALUES (${record.id},${JSON.stringify(record)},0)`;
  }
  settle(id: string, usage?: UsageMetrics): void {
    const row = this.sql<{
      record_json: string;
    }>`SELECT record_json FROM usage_outbox WHERE id=${id}`[0];
    if (!row) return;
    const record: UsageRecord = JSON.parse(row.record_json);
    if (usage) record.usage = usage;
    this.sql`UPDATE usage_outbox SET record_json=${JSON.stringify(record)},ready=1 WHERE id=${id}`;
  }
  recover(): void {
    // DO 重启后，没结算的请求也要留下「用量未知」记录。
    this.sql`UPDATE usage_outbox SET ready=1 WHERE ready=0`;
  }
  async flush(report: (record: UsageRecord) => Promise<unknown>): Promise<void> {
    for (const row of this.sql<{
      id: string;
      record_json: string;
    }>`SELECT id,record_json FROM usage_outbox WHERE ready=1 ORDER BY rowid`) {
      await report(JSON.parse(row.record_json));
      this.sql`DELETE FROM usage_outbox WHERE id=${row.id}`;
    }
  }
}
