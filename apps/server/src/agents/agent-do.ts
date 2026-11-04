/**
 * AgentDO：每个 agent 一个 Durable Object。
 *
 * 现在还是空壳，只做协议握手和心跳。
 * 以后会换成继承 AIChatAgent，加上对话、工具调用、记忆。
 */
import { encodeMessage } from "@sololab/protocol";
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
