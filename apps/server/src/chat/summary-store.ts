import type { Sql } from "../providers/store.ts";

interface SummaryRow {
  upto_seq: number;
  summary: string;
}

export class SummaryStore {
  private readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
    sql`CREATE TABLE IF NOT EXISTS session_summaries (
      session_id TEXT NOT NULL,
      upto_seq INTEGER NOT NULL,
      summary TEXT NOT NULL,
      tokens INTEGER NOT NULL,
      model TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, upto_seq)
    )`;
  }

  latest(session: string): SummaryRow | undefined {
    return this.sql<SummaryRow>`SELECT upto_seq, summary FROM session_summaries
      WHERE session_id = ${session} ORDER BY upto_seq DESC LIMIT 1`[0];
  }

  save(session: string, seq: number, summary: string, tokens: number, model: string): void {
    this.sql`INSERT INTO session_summaries
      (session_id, upto_seq, summary, tokens, model, created_at)
      VALUES (${session}, ${seq}, ${summary}, ${tokens}, ${model}, ${Date.now()})`;
  }
}
