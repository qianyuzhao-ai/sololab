import {
  type CreateMcpRequest,
  McpAuth,
  type McpToolView,
  type McpView,
  type UpdateMcpRequest,
} from "@sololab/protocol";
import { initCapabilityGrants } from "../capability-grants.ts";
import { decryptSecret, encryptSecret } from "../crypto/envelope.ts";
import type { Sql } from "../providers/store.ts";
import type { OAuthData } from "./oauth.ts";
import { McpInputError, normalizeMcpUrl } from "./url.ts";

/** 整个应用最多接几个 MCP 连接。一个 agent 能勾几个不另设上限，靠「一轮工具总数不超过 128」兜底。 */
export const MAX_MCP_CONNECTIONS = 20;

interface Row {
  id: string;
  name: string;
  url: string;
  transport: "http" | "sse";
  enabled: number;
  auth_type: McpAuth["type"];
  auth_cipher: string;
  hint: string;
  version: number;
  status: McpView["status"];
  tools_json: string;
  error: string | null;
  checked_at: number | null;
  oauth_cipher: string | null;
  oauth_status: "authorized" | "reauthorize" | null;
  oauth_expires: number | null;
  oauth_pending: string | null;
  oauth_state: string | null;
}
export interface McpTarget {
  view: McpView;
  auth: McpAuth;
}
const hint = (auth: McpAuth) =>
  auth.type === "none"
    ? "无需认证"
    : auth.type === "bearer"
      ? `…${auth.token.slice(-4)}`
      : auth.type === "headers"
        ? auth.headers.map((h) => h.name).join(", ")
        : "OAuth";

/**
 * MCP 连接和 agent 的使用权限，跑在 UserDO 里（架构文档 v0.10 第 7 节）。
 *
 * - 连接（mcp_connections）归整个应用，在「设置 → 自定义」里统一管理。
 * - 权限（capability_grants）记「哪个 agent 能用哪个连接」。kind 现在只有 mcp，以后 Skill 也放这里。
 * - 能不能用 = 连接整体启用 + 这个 agent 有权限，两个都在这个 DO 里，一次查完。
 * - 默认不给：新连接不自动开给任何 agent，新 agent 也什么都没勾。
 */
export class McpStore {
  private readonly sql: Sql;
  private readonly key: () => Promise<CryptoKey>;
  private readonly local: boolean;
  private readonly now: () => number;
  constructor(
    sql: Sql,
    key: () => Promise<CryptoKey>,
    local = false,
    now: () => number = Date.now,
  ) {
    this.sql = sql;
    this.key = key;
    this.local = local;
    this.now = now;
    sql`CREATE TABLE IF NOT EXISTS mcp_connections(id TEXT PRIMARY KEY,name TEXT NOT NULL,url TEXT NOT NULL,
      transport TEXT NOT NULL,enabled INTEGER NOT NULL,auth_type TEXT NOT NULL,auth_cipher TEXT NOT NULL,hint TEXT NOT NULL,
      version INTEGER NOT NULL,status TEXT NOT NULL,tools_json TEXT NOT NULL DEFAULT '[]',error TEXT,checked_at INTEGER)`;
    const columns = new Set(
      sql<{ name: string }>`PRAGMA table_info(mcp_connections)`.map((c) => c.name),
    );
    if (!columns.has("oauth_cipher")) sql`ALTER TABLE mcp_connections ADD COLUMN oauth_cipher TEXT`;
    if (!columns.has("oauth_status")) sql`ALTER TABLE mcp_connections ADD COLUMN oauth_status TEXT`;
    if (!columns.has("oauth_expires"))
      sql`ALTER TABLE mcp_connections ADD COLUMN oauth_expires INTEGER`;
    if (!columns.has("oauth_pending"))
      sql`ALTER TABLE mcp_connections ADD COLUMN oauth_pending TEXT`;
    if (!columns.has("oauth_state")) sql`ALTER TABLE mcp_connections ADD COLUMN oauth_state TEXT`;
    initCapabilityGrants(sql);
    this.migrateFromPerAgent();
  }

  /**
   * 第一版是每个 agent 各配各的（mcp_creds 表带 agent_id）。只在本地有数据（第 6 块没部署）。
   * 每条搬进 mcp_connections，再给原来那个 agent 加一条权限，然后删掉旧表：
   * 测过的连接不丢，原来能用的 agent 照样能用。中途被打断也没关系，都是 OR IGNORE，下次接着搬。
   */
  private migrateFromPerAgent(): void {
    const old = this.sql<{ name: string }>`SELECT name FROM sqlite_master
      WHERE type='table' AND name='mcp_creds'`;
    if (!old.length) return;
    this
      .sql`INSERT OR IGNORE INTO mcp_connections(id,name,url,transport,enabled,auth_type,auth_cipher,hint,version,
        status,tools_json,error,checked_at)
      SELECT id,name,url,transport,enabled,auth_type,auth_cipher,hint,version,status,tools_json,error,checked_at
      FROM mcp_creds`;
    this.sql`INSERT OR IGNORE INTO capability_grants(agent_id,kind,ref_id,created_at)
      SELECT agent_id,'mcp',id,${this.now()} FROM mcp_creds`;
    this.sql`DROP TABLE mcp_creds`;
  }

  private row(id: string): Row | undefined {
    return this.sql<Row>`SELECT * FROM mcp_connections WHERE id=${id}`[0];
  }
  private view(r: Row): McpView {
    return {
      id: r.id,
      agentIds: this.agentIds(r.id),
      name: r.name,
      url: r.url,
      transport: r.transport,
      enabled: r.enabled === 1,
      authType: r.auth_type,
      credentialHint: r.hint,
      ...(r.auth_type === "oauth"
        ? { oauth: { status: r.oauth_status ?? "unauthorized", expiresAt: r.oauth_expires } }
        : {}),
      version: r.version,
      status: r.status,
      tools: JSON.parse(r.tools_json),
      error: r.error,
      checkedAt: r.checked_at,
    };
  }

  list(): McpView[] {
    return this.sql<Row>`SELECT * FROM mcp_connections ORDER BY rowid`.map((r) => this.view(r));
  }
  get(id: string): McpView | null {
    const r = this.row(id);
    return r ? this.view(r) : null;
  }
  async create(input: CreateMcpRequest): Promise<McpView> {
    const url = normalizeMcpUrl(input.url, this.local);
    const cipher = await encryptSecret(await this.key(), JSON.stringify(input.auth));
    if (this.list().length >= MAX_MCP_CONNECTIONS)
      throw new McpInputError(`最多添加 ${MAX_MCP_CONNECTIONS} 个 MCP 连接`);
    const id = crypto.randomUUID();
    this
      .sql`INSERT INTO mcp_connections(id,name,url,transport,enabled,auth_type,auth_cipher,hint,version,status)
      VALUES(${id},${input.name},${url},${input.transport},${input.enabled ? 1 : 0},${input.auth.type},${cipher},${hint(input.auth)},1,'untested')`;
    return this.get(id) as McpView;
  }
  async update(id: string, input: UpdateMcpRequest): Promise<McpView | null> {
    const old = this.row(id);
    if (!old) return null;
    const url = normalizeMcpUrl(input.url, this.local);
    if (url !== old.url && !input.auth && old.auth_type !== "none")
      throw new McpInputError("修改 MCP 地址时需要重新填写凭证");
    const cipher = input.auth
      ? await encryptSecret(await this.key(), JSON.stringify(input.auth))
      : old.auth_cipher;
    const resetOAuth = !!input.auth || url !== old.url;
    const changed = this
      .sql`UPDATE mcp_connections SET name=${input.name},url=${url},transport=${input.transport},enabled=${input.enabled ? 1 : 0},
      auth_cipher=${cipher},auth_type=${input.auth?.type ?? old.auth_type},hint=${input.auth ? hint(input.auth) : old.hint},version=version+1,
      oauth_cipher=${resetOAuth ? null : old.oauth_cipher},oauth_status=${resetOAuth ? null : old.oauth_status},
      oauth_expires=${resetOAuth ? null : old.oauth_expires},oauth_pending=NULL,oauth_state=NULL,
      status='untested',tools_json='[]',error=NULL,checked_at=NULL WHERE id=${id} AND version=${old.version} RETURNING id`;
    if (!changed.length) throw new McpInputError("连接配置已变化，请重新加载后再保存");
    return this.get(id);
  }
  toggle(id: string, enabled: boolean): McpView | null {
    this
      .sql`UPDATE mcp_connections SET enabled=${enabled ? 1 : 0},version=version+1 WHERE id=${id}`;
    return this.get(id);
  }
  /** 删连接：所有 agent 对它的权限一起删。返回删之前有几个 agent 能用它。 */
  remove(id: string): { removed: boolean; agentCount: number } {
    const agentCount = this.agentIds(id).length;
    const removed = this.sql`DELETE FROM mcp_connections WHERE id=${id} RETURNING id`.length > 0;
    this.sql`DELETE FROM capability_grants WHERE kind='mcp' AND ref_id=${id}`;
    return { removed, agentCount };
  }
  async target(id: string): Promise<McpTarget | null> {
    const r = this.row(id);
    if (!r) return null;
    return {
      view: this.view(r),
      auth:
        r.auth_type === "oauth"
          ? { type: "oauth" }
          : McpAuth.parse(JSON.parse(await decryptSecret(await this.key(), r.auth_cipher))),
    };
  }
  async oauthData(id: string, state?: string) {
    const row = this.row(id);
    if (row?.auth_type !== "oauth" || (state && state !== row.oauth_state)) return null;
    const cipher = state ? row.oauth_pending : row.oauth_cipher;
    const key = await this.key();
    const config = McpAuth.parse(JSON.parse(await decryptSecret(key, row.auth_cipher)));
    if (config.type !== "oauth") return null;
    const data = cipher ? (JSON.parse(await decryptSecret(key, cipher)) as OAuthData) : null;
    return { config, data, view: this.view(row), cipher };
  }

  async saveOAuthPending(id: string, version: number, state: string, data: OAuthData) {
    const cipher = await encryptSecret(await this.key(), JSON.stringify(data));
    return !!this.sql`UPDATE mcp_connections SET oauth_pending=${cipher},oauth_state=${state}
      WHERE id=${id} AND version=${version} AND auth_type='oauth' RETURNING id`.length;
  }

  async finishOAuth(id: string, version: number, state: string, data: OAuthData) {
    const cipher = await encryptSecret(await this.key(), JSON.stringify(data));
    return !!this.sql`UPDATE mcp_connections SET oauth_cipher=${cipher},oauth_status='authorized',
      oauth_expires=${data.expiresAt ?? null},oauth_pending=NULL,oauth_state=NULL,version=version+1,
      status='untested',error=NULL,tools_json='[]',checked_at=NULL
      WHERE id=${id} AND version=${version} AND oauth_state=${state} RETURNING id`.length;
  }

  async refreshOAuth(id: string, version: number, oldCipher: string, data: OAuthData | null) {
    const cipher = data ? await encryptSecret(await this.key(), JSON.stringify(data)) : oldCipher;
    return !!this.sql`UPDATE mcp_connections SET oauth_cipher=${cipher},
      oauth_status=${data ? "authorized" : "reauthorize"},oauth_expires=${data?.expiresAt ?? null}
      WHERE id=${id} AND version=${version} AND oauth_cipher=${oldCipher} AND oauth_status='authorized' RETURNING id`
      .length;
  }

  recordCheck(
    id: string,
    version: number,
    result: { tools: McpToolView[]; error: string | null },
  ): McpView | null {
    this
      .sql`UPDATE mcp_connections SET status=${result.error ? "failed" : "ready"},tools_json=${JSON.stringify(result.tools)},error=${result.error},checked_at=${Date.now()}
      WHERE id=${id} AND version=${version}`;
    return this.get(id);
  }

  // ---- 使用权限 ----

  /** 能用这个连接的 agent。 */
  agentIds(mcpId: string): string[] {
    return this.sql<{ agent_id: string }>`SELECT agent_id FROM capability_grants
      WHERE kind='mcp' AND ref_id=${mcpId} ORDER BY created_at, agent_id`.map((r) => r.agent_id);
  }
  /** 这个 agent 被授权的连接（不管启没启用）。 */
  mcpIdsFor(agentId: string): string[] {
    return this.sql<{ ref_id: string }>`SELECT g.ref_id FROM capability_grants g
      JOIN mcp_connections c ON c.id = g.ref_id
      WHERE g.kind='mcp' AND g.agent_id=${agentId} ORDER BY c.rowid`.map((r) => r.ref_id);
  }
  /** 这几个 id 里，哪些不是这个应用的连接（保存 agent 时用来报 400）。 */
  unknownIds(ids: string[]): string[] {
    return ids.filter((id) => !this.row(id));
  }
  /** 整份替换一个 agent 的 MCP 权限。调用前先用 unknownIds 校验。 */
  setGrants(agentId: string, mcpIds: string[]): void {
    const keep = new Set(mcpIds);
    for (const id of this.mcpIdsFor(agentId)) {
      if (!keep.has(id)) {
        this
          .sql`DELETE FROM capability_grants WHERE agent_id=${agentId} AND kind='mcp' AND ref_id=${id}`;
      }
    }
    for (const id of keep) {
      this.sql`INSERT OR IGNORE INTO capability_grants(agent_id,kind,ref_id,created_at)
        VALUES(${agentId},'mcp',${id},${this.now()})`;
    }
  }
  /** 这个 agent 现在能用的连接：有权限并且整体启用。 */
  usableFor(agentId: string): McpView[] {
    return this.mcpIdsFor(agentId)
      .map((id) => this.get(id))
      .filter((c): c is McpView => !!c?.enabled);
  }
  /** 删 agent：它的权限一起删，连接本身不动。 */
  removeAgent(agentId: string): void {
    this.sql`DELETE FROM capability_grants WHERE agent_id=${agentId}`;
  }
}
