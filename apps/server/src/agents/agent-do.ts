/**
 * AgentDO：每个 agent 一个 Durable Object。
 *
 * 现在做：协议握手和心跳；存这个 agent 的人格描述和用哪个模型。
 * 以后会换成继承 AIChatAgent，加上对话、工具调用、记忆。
 * 名字是「用户 id:agent id」，由 Worker 根据登录用户拼，见 names.ts。
 */
import { encodeMessage, type ModelRef } from "@sololab/protocol";
import { Agent, type AgentStaticOptions, type Connection, type WSMessage } from "agents";
import {
  handleClientFrame,
  INITIAL_SESSION,
  readProtocolPolicy,
  type SessionState,
} from "../protocol/session.ts";

export class AgentDO extends Agent<Env> {
  // 连接时不要把实例名发给客户端。
  static override options: AgentStaticOptions = { sendIdentityOnConnect: false };

  /**
   * 不让 SDK 往客户端推它自己的消息（状态同步、MCP 列表等）。
   * 客户端只应该收到 packages/protocol 里定义的消息。
   * 以后 Web 端临时用 useAgentChat 时，只给那类连接返回 true。
   */
  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private profileReady = false;

  /** 这个 agent 自己的配置，只有一行。用户画像覆盖（profile_override）等做 agent 编辑时再加。 */
  private ensureProfileTable(): void {
    if (this.profileReady) return;
    this.sql`CREATE TABLE IF NOT EXISTS profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      persona TEXT NOT NULL DEFAULT '',
      model_json TEXT,
      updated_at INTEGER NOT NULL
    )`;
    this.profileReady = true;
  }

  /** 写入人格描述和模型。创建 agent 时由 Worker 调用。 */
  async configure(input: { persona: string; model: ModelRef }): Promise<void> {
    this.ensureProfileTable();
    this.sql`INSERT INTO profile (id, persona, model_json, updated_at)
      VALUES (1, ${input.persona}, ${JSON.stringify(input.model)}, ${Date.now()})
      ON CONFLICT (id) DO UPDATE SET persona = excluded.persona,
        model_json = excluded.model_json, updated_at = excluded.updated_at`;
  }

  /** 读配置。还没配置过时 persona 是空、model 是 null。 */
  async getConfig(): Promise<{ persona: string; model: ModelRef | null }> {
    this.ensureProfileTable();
    const row = this.sql<{ persona: string; model_json: string | null }>`
      SELECT persona, model_json FROM profile WHERE id = 1`[0];
    return {
      persona: row?.persona ?? "",
      model: row?.model_json ? (JSON.parse(row.model_json) as ModelRef) : null,
    };
  }

  override onConnect(connection: Connection<SessionState>): void {
    connection.setState(INITIAL_SESSION);
  }

  override onMessage(connection: Connection<SessionState>, message: WSMessage): void {
    const policy = readProtocolPolicy(this.env.MIN_PROTOCOL_VERSION);
    const result = handleClientFrame(
      connection.state ?? INITIAL_SESSION,
      typeof message === "string" ? message : null,
      policy,
      Date.now(),
    );

    connection.setState(result.state);
    for (const reply of result.replies) {
      connection.send(encodeMessage(reply));
    }
    if (result.close) {
      connection.close(result.close.code, result.close.reason);
    }
  }
}
