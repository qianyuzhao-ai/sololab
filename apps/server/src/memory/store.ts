import type { MemoryListResponse, MemoryView } from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";

type Row = {
  rowid: number;
  id: string;
  content: string;
  tags_json: string;
  source_session: string;
  source_seq: number;
  created_at: number;
};

function view(row: Row): MemoryView {
  return {
    id: row.id,
    content: row.content,
    tags: JSON.parse(row.tags_json) as string[],
    sourceSession: row.source_session,
    sourceSeq: row.source_seq,
    createdAt: row.created_at,
  };
}

export class MemoryStore {
  private readonly sql: Sql;
  private readonly transaction: <T>(callback: () => T) => T;

  constructor(sql: Sql, transaction: <T>(callback: () => T) => T) {
    this.sql = sql;
    this.transaction = transaction;
    sql`CREATE TABLE IF NOT EXISTS memories (
      rowid INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      source_session TEXT NOT NULL,
      source_seq INTEGER NOT NULL,
      vector_id TEXT,
      embedding_model TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`;
    sql`CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(content, tokenize='trigram')`;
  }

  add(content: string, tags: string[], session: string, seq: number): MemoryView {
    return this.transaction(() => {
      const id = crypto.randomUUID();
      const row = this.sql<Row>`INSERT INTO memories
        (id, content, tags_json, source_session, source_seq, created_at)
        VALUES (${id}, ${content}, ${JSON.stringify(tags)}, ${session}, ${seq}, ${Date.now()})
        RETURNING rowid, *`[0];
      if (!row) throw new Error("记忆写入失败");
      this.sql`INSERT INTO memories_fts(rowid, content) VALUES (${row.rowid}, ${content})`;
      return view(row);
    });
  }

  get(id: string): MemoryView | undefined {
    const row = this.sql<Row>`SELECT * FROM memories WHERE id=${id}`[0];
    return row && view(row);
  }

  list(before = Number.MAX_SAFE_INTEGER): MemoryListResponse {
    const rows = this.sql<Row>`SELECT rowid, * FROM memories
      WHERE rowid < ${before} ORDER BY rowid DESC LIMIT 51`;
    return {
      memories: rows.slice(0, 50).map(view),
      nextCursor: rows.length > 50 ? (rows[49]?.rowid ?? null) : null,
    };
  }

  search(query: string, limit: number): MemoryView[] {
    const words = query.match(/[\p{L}\p{N}]+/gu) ?? [];
    const grams = new Set<string>();
    for (const word of words) {
      const chars = Array.from(word);
      if (chars.length <= 3) grams.add(word);
      else for (let i = 0; i <= chars.length - 3; i++) grams.add(chars.slice(i, i + 3).join(""));
    }
    const match = [...grams]
      .filter((g) => Array.from(g).length >= 3)
      .slice(0, 64)
      .map((g) => `"${g}"`)
      .join(" OR ");
    const rows = match
      ? this.sql<Row>`SELECT m.* FROM memories_fts f JOIN memories m ON m.rowid=f.rowid
      WHERE memories_fts MATCH ${match} ORDER BY rank, m.rowid DESC LIMIT ${limit}`
      : [];
    if (rows.length) return rows.map(view);
    const needle = words.join(" ");
    if (!needle) return [];
    return this.sql<Row>`SELECT * FROM memories WHERE instr(lower(content), lower(${needle})) > 0
      ORDER BY rowid DESC LIMIT ${limit}`.map(view);
  }

  remove(id?: string): string[] {
    return this.transaction(() => {
      const rows =
        id === undefined
          ? this.sql<Row>`DELETE FROM memories RETURNING rowid, id`
          : this.sql<Row>`DELETE FROM memories WHERE id=${id} RETURNING rowid, id`;
      if (id === undefined) this.sql`DELETE FROM memories_fts`;
      else if (rows[0]) this.sql`DELETE FROM memories_fts WHERE rowid=${rows[0].rowid}`;
      return rows.map((row) => row.id);
    });
  }

  pending(): { id: string; content: string }[] {
    return this.sql<{ id: string; content: string }>`SELECT id, content FROM memories
      WHERE vector_id IS NULL AND attempts < 3 ORDER BY rowid LIMIT 10`;
  }

  retryExhausted(): void {
    this.sql`UPDATE memories SET attempts=0 WHERE vector_id IS NULL AND attempts >= 3`;
  }

  indexed(id: string, model: string): boolean {
    return (
      this.sql`UPDATE memories SET vector_id=${id}, embedding_model=${model}
      WHERE id=${id} RETURNING id`.length > 0
    );
  }

  failed(id: string): void {
    this.sql`UPDATE memories SET attempts=attempts+1 WHERE id=${id}`;
  }
}
