import {
  type CreateMcpRequest,
  McpAuth,
  type McpToolView,
  type McpView,
  type UpdateMcpRequest,
} from "@sololab/protocol";
import { decryptSecret, encryptSecret } from "../crypto/envelope.ts";
import type { Sql } from "../providers/store.ts";
import { McpInputError, normalizeMcpUrl } from "./url.ts";

interface Row {
  id: string;
  agent_id: string;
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
      : auth.headers.map((h) => h.name).join(", ");
function view(r: Row): McpView {
  return {
    id: r.id,
    agentId: r.agent_id,
    name: r.name,
    url: r.url,
    transport: r.transport,
    enabled: r.enabled === 1,
    authType: r.auth_type,
    credentialHint: r.hint,
    version: r.version,
    status: r.status,
    tools: JSON.parse(r.tools_json),
    error: r.error,
    checkedAt: r.checked_at,
  };
}

export class McpStore {
  private readonly sql: Sql;
  private readonly key: () => Promise<CryptoKey>;
  private readonly local: boolean;
  constructor(sql: Sql, key: () => Promise<CryptoKey>, local = false) {
    this.sql = sql;
    this.key = key;
    this.local = local;
    sql`CREATE TABLE IF NOT EXISTS mcp_creds(id TEXT PRIMARY KEY,agent_id TEXT NOT NULL,name TEXT NOT NULL,url TEXT NOT NULL,
      transport TEXT NOT NULL,enabled INTEGER NOT NULL,auth_type TEXT NOT NULL,auth_cipher TEXT NOT NULL,hint TEXT NOT NULL,
      version INTEGER NOT NULL,status TEXT NOT NULL,tools_json TEXT NOT NULL DEFAULT '[]',error TEXT,checked_at INTEGER)`;
    sql`CREATE INDEX IF NOT EXISTS mcp_agent ON mcp_creds(agent_id)`;
  }
  private row(agentId: string, id: string): Row | undefined {
    return this.sql<Row>`SELECT * FROM mcp_creds WHERE agent_id=${agentId} AND id=${id}`[0];
  }
  list(agentId: string): McpView[] {
    return this.sql<Row>`SELECT * FROM mcp_creds WHERE agent_id=${agentId} ORDER BY rowid`.map(
      view,
    );
  }
  get(agentId: string, id: string): McpView | null {
    const r = this.row(agentId, id);
    return r ? view(r) : null;
  }
  async create(agentId: string, input: CreateMcpRequest): Promise<McpView> {
    const url = normalizeMcpUrl(input.url, this.local);
    const cipher = await encryptSecret(await this.key(), JSON.stringify(input.auth));
    if (this.list(agentId).length >= 5)
      throw new McpInputError("每个 Agent 最多添加 5 个 MCP 连接");
    const id = crypto.randomUUID();
    this
      .sql`INSERT INTO mcp_creds(id,agent_id,name,url,transport,enabled,auth_type,auth_cipher,hint,version,status)
      VALUES(${id},${agentId},${input.name},${url},${input.transport},${input.enabled ? 1 : 0},${input.auth.type},${cipher},${hint(input.auth)},1,'untested')`;
    return this.get(agentId, id) as McpView;
  }
  async update(agentId: string, id: string, input: UpdateMcpRequest): Promise<McpView | null> {
    const old = this.row(agentId, id);
    if (!old) return null;
    const url = normalizeMcpUrl(input.url, this.local);
    if (url !== old.url && !input.auth && old.auth_type !== "none")
      throw new McpInputError("修改 MCP 地址时需要重新填写凭证");
    const cipher = input.auth
      ? await encryptSecret(await this.key(), JSON.stringify(input.auth))
      : old.auth_cipher;
    const changed = this
      .sql`UPDATE mcp_creds SET name=${input.name},url=${url},transport=${input.transport},enabled=${input.enabled ? 1 : 0},
      auth_cipher=${cipher},auth_type=${input.auth?.type ?? old.auth_type},hint=${input.auth ? hint(input.auth) : old.hint},version=version+1,
      status='untested',tools_json='[]',error=NULL,checked_at=NULL WHERE id=${id} AND agent_id=${agentId} AND version=${old.version} RETURNING id`;
    if (!changed.length) throw new McpInputError("连接配置已变化，请重新加载后再保存");
    return this.get(agentId, id);
  }
  toggle(agentId: string, id: string, enabled: boolean): McpView | null {
    this
      .sql`UPDATE mcp_creds SET enabled=${enabled ? 1 : 0},version=version+1 WHERE agent_id=${agentId} AND id=${id}`;
    return this.get(agentId, id);
  }
  remove(agentId: string, id: string): boolean {
    return (
      this.sql`DELETE FROM mcp_creds WHERE agent_id=${agentId} AND id=${id} RETURNING id`.length > 0
    );
  }
  removeAgent(agentId: string): void {
    this.sql`DELETE FROM mcp_creds WHERE agent_id=${agentId}`;
  }
  async target(agentId: string, id: string): Promise<McpTarget | null> {
    const r = this.row(agentId, id);
    if (!r) return null;
    return {
      view: view(r),
      auth: McpAuth.parse(JSON.parse(await decryptSecret(await this.key(), r.auth_cipher))),
    };
  }
  recordCheck(
    agentId: string,
    id: string,
    version: number,
    result: { tools: McpToolView[]; error: string | null },
  ): McpView | null {
    this
      .sql`UPDATE mcp_creds SET status=${result.error ? "failed" : "ready"},tools_json=${JSON.stringify(result.tools)},error=${result.error},checked_at=${Date.now()}
      WHERE agent_id=${agentId} AND id=${id} AND version=${version}`;
    return this.get(agentId, id);
  }
}
