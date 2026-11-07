import type { SkillDetail, SkillView } from "@sololab/protocol";
import { initCapabilityGrants } from "../capability-grants.ts";
import type { Sql } from "../providers/store.ts";
import { type parseSkill, SKILL_SCRIPT_NOTICE } from "./parse.ts";

type Draft = ReturnType<typeof parseSkill>;
type Row = {
  id: string;
  name: string;
  description: string;
  enabled: number;
  has_scripts: number;
  agent_count: number;
  updated_at: number;
  markdown: string;
};

function view(r: Row): SkillView {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    enabled: !!r.enabled,
    hasScripts: !!r.has_scripts,
    agentCount: r.agent_count,
    updatedAt: r.updated_at,
  };
}

export class SkillStore {
  private readonly sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    initCapabilityGrants(sql);
    sql`CREATE TABLE IF NOT EXISTS skills (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'prompt', content TEXT NOT NULL, markdown TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1, has_scripts INTEGER NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    )`;
  }

  list(): SkillView[] {
    return this.sql<Row>`SELECT id,name,description,enabled,has_scripts,updated_at,
      (SELECT count(*) FROM capability_grants WHERE kind='skill' AND ref_id=s.id) AS agent_count
      FROM skills s WHERE kind='prompt' ORDER BY name`.map(view);
  }

  get(id: string): SkillDetail | null {
    const row = this.sql<Row>`SELECT s.*,
      (SELECT count(*) FROM capability_grants WHERE kind='skill' AND ref_id=s.id) AS agent_count
      FROM skills s WHERE id=${id} AND kind='prompt'`[0];
    return row ? { ...view(row), markdown: row.markdown } : null;
  }

  save(draft: Draft, id?: string): SkillDetail | { inputError: string } | null {
    const existing = this.sql<{ id: string }>`SELECT id FROM skills WHERE name=${draft.name}`[0];
    if (existing && existing.id !== id) return { inputError: "这个 Skill 名称已被使用" };
    const now = Date.now();
    const { name, description, content, markdown, hasScripts } = draft;
    if (id) {
      this.sql`UPDATE skills SET name=${name},description=${description},content=${content},
        markdown=${markdown},has_scripts=${Number(hasScripts)},updated_at=${now},version=version+1
        WHERE id=${id} AND kind='prompt'`;
      return this.get(id);
    }
    const created = crypto.randomUUID();
    this
      .sql`INSERT INTO skills(id,name,description,content,markdown,has_scripts,created_at,updated_at)
      VALUES (${created},${name},${description},${content},${markdown},${Number(hasScripts)},${now},${now})`;
    return this.get(created);
  }

  toggle(id: string, enabled: boolean): SkillDetail | null {
    this.sql`UPDATE skills SET enabled=${Number(enabled)},updated_at=${Date.now()},version=version+1
      WHERE id=${id} AND kind='prompt'`;
    return this.get(id);
  }

  remove(id: string): boolean {
    const removed = this.sql`DELETE FROM skills WHERE id=${id} AND kind='prompt' RETURNING id`;
    if (!removed.length) return false;
    this.sql`DELETE FROM capability_grants WHERE kind='skill' AND ref_id=${id}`;
    return true;
  }

  idsFor(agentId: string): string[] {
    return this.sql<{ ref_id: string }>`SELECT ref_id FROM capability_grants
      WHERE agent_id=${agentId} AND kind='skill' ORDER BY ref_id`.map((r) => r.ref_id);
  }

  setGrants(agentId: string, ids: string[]): void {
    this.sql`DELETE FROM capability_grants WHERE agent_id=${agentId} AND kind='skill'`;
    for (const id of new Set(ids)) {
      this.sql`INSERT INTO capability_grants(agent_id,kind,ref_id,created_at)
        VALUES (${agentId},'skill',${id},${Date.now()})`;
    }
  }

  catalog(agentId: string): { name: string; description: string }[] {
    return this.sql<{ name: string; description: string }>`SELECT s.name,s.description FROM skills s
      JOIN capability_grants g ON g.ref_id=s.id AND g.kind='skill'
      WHERE g.agent_id=${agentId} AND s.enabled=1 AND s.kind='prompt' ORDER BY s.name`;
  }

  load(agentId: string, name: string): string | null {
    const row = this.sql<{
      content: string;
      has_scripts: number;
    }>`SELECT s.content,s.has_scripts FROM skills s
      JOIN capability_grants g ON g.ref_id=s.id AND g.kind='skill'
      WHERE g.agent_id=${agentId} AND s.name=${name} AND s.enabled=1 AND s.kind='prompt'`[0];
    return row
      ? row.has_scripts
        ? `${SKILL_SCRIPT_NOTICE}\n\n${row.content}`
        : row.content
      : null;
  }
}
