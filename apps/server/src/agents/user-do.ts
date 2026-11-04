/**
 * UserDO：每个用户一个 Durable Object。
 *
 * 以后放：Provider 配置（加密的 API Key）、主 agent 指针、默认用户画像、
 * agent 目录、Task 表、用量汇总。现在只是个空壳，确认绑定和调用通了。
 */
import { Agent, type AgentStaticOptions } from "agents";

export class UserDO extends Agent<Env> {
  static override options: AgentStaticOptions = { sendIdentityOnConnect: false };

  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  /** 给 Worker 通过 RPC 调用，验证 UserDO 能正常工作。 */
  async ping(): Promise<{ ok: true; name: string }> {
    return { ok: true, name: this.name };
  }
}
