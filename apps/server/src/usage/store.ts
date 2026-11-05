import type {
  BudgetUsage,
  Currency,
  UsageQuery,
  UsageRecord,
  UsageResponse,
  UsageRow,
} from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";
import { usageDay } from "./metrics.ts";
import { costNanos } from "./pricing.ts";
import { migrateUsage } from "./schema.ts";
import { UsageSettings } from "./settings.ts";

export type Transaction = <T>(body: () => T) => T;

export class UsageStore {
  readonly settings: UsageSettings;
  private readonly sql: Sql;
  private readonly transaction: Transaction;
  private readonly now: () => number;
  constructor(sql: Sql, transaction: Transaction, now: () => number = Date.now) {
    this.sql = sql;
    this.transaction = transaction;
    this.now = now;
    migrateUsage(sql, now());
    this.settings = new UsageSettings(sql);
  }

  record(record: UsageRecord): boolean {
    const { usage, price } = record;
    const day = usageDay(record.at),
      cost = costNanos(usage, price);
    const missing = Number(
      usage.inputTokens === null || usage.outputTokens === null || usage.totalTokens === null,
    );
    const details = Number(
      usage.cacheReadTokens === null ||
        usage.cacheWriteTokens === null ||
        usage.reasoningTokens === null,
    );
    return this.transaction(() => {
      const inserted = this.sql`INSERT OR IGNORE INTO usage_records
        (id,agent_id,task_id,day,record_json,total_tokens,cost_nanos,currency)
        VALUES (${record.id},${record.agentId},${record.taskId},${day},${JSON.stringify(record)},${usage.totalTokens},${cost},${price?.currency ?? null}) RETURNING id`;
      if (!inserted.length) return false;
      this.sql`INSERT INTO usage_daily
        (day,agent_id,agent_name,provider_id,provider_name,model,currency,input_tokens,output_tokens,total_tokens,
          cache_read,cache_write,reasoning,calls,missing_usage,missing_details,estimated,unpriced,cost_nanos)
        VALUES (${day},${record.agentId},${record.agentName},${record.providerId},${record.providerName},${record.model},${price?.currency ?? ""},
          ${usage.inputTokens ?? 0},${usage.outputTokens ?? 0},${usage.totalTokens ?? 0},${usage.cacheReadTokens ?? 0},${usage.cacheWriteTokens ?? 0},${usage.reasoningTokens ?? 0},
          1,${missing},${details},${Number(usage.estimated === true)},${Number(cost === null)},${cost ?? 0})
        ON CONFLICT(day,agent_id,provider_id,model,currency) DO UPDATE SET
          agent_name=excluded.agent_name,provider_name=excluded.provider_name,
          input_tokens=input_tokens+excluded.input_tokens,output_tokens=output_tokens+excluded.output_tokens,total_tokens=total_tokens+excluded.total_tokens,
          cache_read=cache_read+excluded.cache_read,cache_write=cache_write+excluded.cache_write,reasoning=reasoning+excluded.reasoning,
          calls=calls+1,missing_usage=missing_usage+excluded.missing_usage,missing_details=missing_details+excluded.missing_details,
          estimated=estimated+excluded.estimated,
          unpriced=unpriced+excluded.unpriced,cost_nanos=cost_nanos+excluded.cost_nanos`;
      return true;
    });
  }

  query(query: UsageQuery): UsageResponse {
    const agent = query.agentId ?? null,
      provider = query.providerId ?? null,
      model = query.model ?? null;
    const rows = this
      .sql<UsageRow>`SELECT day,agent_id AS agentId,agent_name AS agentName,provider_id AS providerId,provider_name AS providerName,model,
      input_tokens AS inputTokens,output_tokens AS outputTokens,total_tokens AS totalTokens,
      cache_read AS cacheReadTokens,cache_write AS cacheWriteTokens,reasoning AS reasoningTokens,calls,
      missing_usage AS missingUsage,missing_details AS missingDetails,estimated,unpriced,NULLIF(currency,'') AS currency,cost_nanos AS costNanos
      FROM usage_daily WHERE day>=${query.from} AND day<=${query.to}
      AND (${agent} IS NULL OR agent_id=${agent}) AND (${provider} IS NULL OR provider_id=${provider}) AND (${model} IS NULL OR model=${model})
      ORDER BY day,agent_id,provider_id,model`;
    return {
      since:
        this.sql<{ since: number }>`SELECT since FROM usage_meta WHERE id=1`[0]?.since ??
        this.now(),
      rows,
      timeZone: "Asia/Shanghai",
    };
  }

  spent(agentId: string, taskId: string | null = null): BudgetUsage {
    const month = `${usageDay(this.now()).slice(0, 7)}-01`;
    const rows = this.sql<{
      currency: Currency | null;
      tokens: number;
      cost: number;
      missing: number;
      unpriced: number;
    }>`
      SELECT currency,COALESCE(SUM(total_tokens),0) AS tokens,COALESCE(SUM(cost_nanos),0) AS cost,
        SUM(CASE WHEN total_tokens IS NULL THEN 1 ELSE 0 END) AS missing,
        SUM(CASE WHEN cost_nanos IS NULL THEN 1 ELSE 0 END) AS unpriced
      FROM usage_records WHERE agent_id=${agentId}
        AND ((${taskId} IS NOT NULL AND task_id=${taskId}) OR (${taskId} IS NULL AND day>=${month})) GROUP BY currency`;
    return {
      tokens: rows.reduce((s, r) => s + r.tokens, 0),
      amounts: rows.flatMap((r) => (r.currency ? [{ currency: r.currency, nanos: r.cost }] : [])),
      missingUsage: rows.reduce((s, r) => s + r.missing, 0),
      unpriced: rows.reduce((s, r) => s + r.unpriced, 0),
    };
  }
}
