import type { Sql } from "./providers/store.ts";

export function initCapabilityGrants(sql: Sql): void {
  sql`CREATE TABLE IF NOT EXISTS capability_grants(agent_id TEXT NOT NULL,kind TEXT NOT NULL,ref_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,PRIMARY KEY(agent_id,kind,ref_id))`;
  sql`CREATE INDEX IF NOT EXISTS capability_grants_ref ON capability_grants(kind,ref_id)`;
}
