import type { DeviceHello, LocalServer, LocalTool } from "@sololab/protocol";
import { initCapabilityGrants } from "../capability-grants.ts";
import type { Sql } from "../providers/store.ts";

type Row = {
  id: string;
  device_id: string;
  device_name: string;
  name: string;
  revision: string;
  enabled: number;
  tools_json: string;
};
const view = (row: Row) => ({
  id: row.id,
  deviceId: row.device_id,
  deviceName: row.device_name,
  name: row.name,
  enabled: !!row.enabled,
  tools: JSON.parse(row.tools_json) as LocalTool[],
});

export class LocalMcpStore {
  private readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
    initCapabilityGrants(sql);
    sql`CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY, platform TEXT NOT NULL, name TEXT NOT NULL,
      last_seen_at INTEGER NOT NULL, protocol_version INTEGER NOT NULL
    )`;
    sql`CREATE TABLE IF NOT EXISTS local_mcp_servers (
      id TEXT PRIMARY KEY, device_id TEXT NOT NULL, name TEXT NOT NULL,
      command TEXT NOT NULL, args_json TEXT NOT NULL, env_names_json TEXT NOT NULL,
      revision TEXT NOT NULL, enabled INTEGER NOT NULL, tools_json TEXT NOT NULL, created_at INTEGER NOT NULL
    )`;
    sql`CREATE INDEX IF NOT EXISTS local_mcp_device ON local_mcp_servers(device_id)`;
  }

  register(device: DeviceHello, protocol: number): void {
    this
      .sql`INSERT INTO devices VALUES (${device.deviceId}, ${device.platform}, ${device.name}, ${Date.now()}, ${protocol})
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,last_seen_at=excluded.last_seen_at,protocol_version=excluded.protocol_version`;
  }

  publish(deviceId: string, servers: LocalServer[]): void {
    const ids = new Set(servers.map((s) => s.id));
    if (ids.size !== servers.length) throw new Error("本机 MCP ID 重复");
    for (const server of servers) {
      const owner = this.sql<{
        device_id: string;
      }>`SELECT device_id FROM local_mcp_servers WHERE id=${server.id}`[0];
      if (owner && owner.device_id !== deviceId) throw new Error("本机 MCP ID 已被另一台设备使用");
      this
        .sql`INSERT INTO local_mcp_servers VALUES (${server.id},${deviceId},${server.name},${server.command},
        ${JSON.stringify(server.args)},${JSON.stringify(server.envNames)},${server.revision},${Number(server.enabled)},${JSON.stringify(server.tools)},${Date.now()})
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,command=excluded.command,args_json=excluded.args_json,
          env_names_json=excluded.env_names_json,revision=excluded.revision,enabled=excluded.enabled,tools_json=excluded.tools_json`;
    }
    for (const { id } of this.sql<{
      id: string;
    }>`SELECT id FROM local_mcp_servers WHERE device_id=${deviceId}`) {
      if (ids.has(id)) continue;
      this.sql`DELETE FROM local_mcp_servers WHERE id=${id}`;
      this.sql`DELETE FROM capability_grants WHERE kind='local_mcp' AND ref_id=${id}`;
    }
    this.sql`UPDATE devices SET last_seen_at=${Date.now()} WHERE id=${deviceId}`;
  }

  list() {
    return this.sql<Row>`SELECT s.*, d.name AS device_name FROM local_mcp_servers s
      JOIN devices d ON d.id=s.device_id ORDER BY s.created_at,s.id`.map(view);
  }

  targets(agentId: string) {
    return this.sql<Row>`SELECT s.*,d.name AS device_name FROM local_mcp_servers s
      JOIN devices d ON d.id=s.device_id JOIN capability_grants g ON g.ref_id=s.id
      WHERE g.kind='local_mcp' AND g.agent_id=${agentId} AND s.enabled=1`.map((row) => ({
      ...view(row),
      revision: row.revision,
    }));
  }

  idsFor(agentId: string): string[] {
    return this.sql<{ ref_id: string }>`SELECT ref_id FROM capability_grants
      WHERE kind='local_mcp' AND agent_id=${agentId} ORDER BY ref_id`.map((r) => r.ref_id);
  }

  has(id: string): boolean {
    return !!this.sql`SELECT id FROM local_mcp_servers WHERE id=${id}`.length;
  }

  setGrants(agentId: string, ids: string[]): void {
    this.sql`DELETE FROM capability_grants WHERE kind='local_mcp' AND agent_id=${agentId}`;
    for (const id of new Set(ids)) {
      this.sql`INSERT INTO capability_grants VALUES (${agentId},'local_mcp',${id},${Date.now()})`;
    }
  }
}
