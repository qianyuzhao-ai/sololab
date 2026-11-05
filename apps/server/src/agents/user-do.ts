/**
 * UserDO：每个用户一个 Durable Object，名字就是用户 id。
 *
 * 现在放：Provider 配置（API Key 用信封加密存）、「关于你」、agent 目录、主 agent 指针、
 * 每个 agent 的状态（侧栏用）。以后放：Task 表、用量汇总。
 *
 * Worker 通过 RPC 调这里的方法。解密 Key 只在这个 DO 里发生，明文不出服务端。
 *
 * 客户端还会连一条 WebSocket 上来（GET /api/me/ws），收全局事件：
 * 某个 agent 开始 / 结束回复（user.activity）、某类数据变了（user.changed）。
 */
import {
  type AgentActivity,
  type AgentView,
  type ChangeTopic,
  type CreateAgentRequest,
  type CreateProviderRequest,
  encodeMessage,
  type OnboardingState,
  type ProviderView,
  type ServerMessage,
  type TestProviderResponse,
  type UpdateAgentRequest,
  type UpdateProviderRequest,
  type UserProfile,
} from "@sololab/protocol";
import { Agent, type AgentStaticOptions, type Connection, type WSMessage } from "agents";
import { importMasterKey } from "../crypto/envelope.ts";
import {
  handleClientFrame,
  INITIAL_SESSION,
  readProtocolPolicy,
  type SessionState,
} from "../protocol/session.ts";
import { checkProvider, type ProviderTarget } from "../providers/check.ts";
import { ProviderInputError, ProviderStore } from "../providers/store.ts";
import type { AgentRole, AgentSummary } from "../tools/index.ts";
import { AccountStore } from "./account-store.ts";

/** 用户输入有问题时的返回。错误类型过不了 RPC，所以改成普通对象。 */
export type InputError = { inputError: string };

export class UserDO extends Agent<Env> {
  static override options: AgentStaticOptions = { sendIdentityOnConnect: false };

  private store?: ProviderStore;
  private account?: AccountStore;

  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private providers(): ProviderStore {
    this.store ??= new ProviderStore(this.sql.bind(this), () =>
      importMasterKey(this.env.MASTER_KEY),
    );
    return this.store;
  }

  private accounts(): AccountStore {
    this.account ??= new AccountStore(this.sql.bind(this));
    return this.account;
  }

  /** 引导做到哪了，从数据算出来。 */
  async getOnboarding(): Promise<OnboardingState> {
    return this.accounts().onboarding(this.providers().list().length > 0);
  }

  async getProfile(): Promise<UserProfile> {
    return this.accounts().profile();
  }

  async setProfile(profile: UserProfile): Promise<UserProfile> {
    const saved = this.accounts().setProfile(profile);
    this.changed("profile");
    return saved;
  }

  async listAgents(): Promise<AgentView[]> {
    return this.accounts().listAgents();
  }

  async getAgent(id: string): Promise<AgentView | null> {
    return this.accounts().getAgent(id);
  }

  /**
   * 在目录里登记一个 agent（第一个自动成为主 agent）。
   * 人格和模型由 Worker 接着写进这个 agent 自己的 AgentDO。
   */
  async createAgent(input: CreateAgentRequest): Promise<AgentView | InputError> {
    if (!this.providers().get(input.model.providerId)) {
      return { inputError: "选的 Provider 不存在" };
    }
    const agent = this.accounts().createAgent({ name: input.name, color: input.color });
    this.changed("agents");
    return agent;
  }

  /** 改名字、颜色（人格、模型在 AgentDO 里，由 Worker 接着写）。 */
  async updateAgent(id: string, input: UpdateAgentRequest): Promise<AgentView | InputError | null> {
    if (!this.providers().get(input.model.providerId)) {
      return { inputError: "选的 Provider 不存在" };
    }
    const agent = this.accounts().updateAgent(id, { name: input.name, color: input.color });
    if (agent) this.changed("agents");
    return agent;
  }

  /** 从目录里删掉一个工作 agent。它自己的数据由 Worker 接着让 AgentDO 清掉。 */
  async deleteAgent(id: string): Promise<"deleted" | "not_found" | "primary"> {
    const result = this.accounts().deleteAgent(id);
    if (result === "deleted") this.changed("agents");
    return result;
  }

  /** 这个 agent 现在是什么角色。AgentDO 每轮生成前问一次，按角色挂工具。 */
  async roleOf(agentId: string): Promise<AgentRole> {
    return this.accounts().primaryAgentId() === agentId ? "primary" : "worker";
  }

  /** 工作 agent 列表（不含主 agent），带是否正在忙。给主 agent 的 list_agents 工具用。 */
  async listWorkers(): Promise<AgentSummary[]> {
    const busy = new Map(
      this.accounts()
        .activities()
        .map((a) => [a.agentId, a.busy]),
    );
    return this.accounts()
      .listAgents()
      .filter((a) => !a.isPrimary)
      .map((a) => ({ id: a.id, name: a.name, busy: busy.get(a.id) ?? false }));
  }

  /** AgentDO 通知：某个 agent 开始 / 结束回复了。记下来，推给这个用户所有的连接。 */
  async reportActivity(activity: AgentActivity): Promise<void> {
    this.accounts().setActivity(activity);
    this.broadcastUser({ type: "user.activity", activity });
  }

  /**
   * 给 AgentDO 调模型用：解密出 Key。只在服务端两个 DO 之间传，不会返回给客户端。
   * Provider 已经删了就返回 null。
   */
  async resolveModel(providerId: string): Promise<ProviderTarget | null> {
    return this.providers().target(providerId);
  }

  async listProviders(): Promise<ProviderView[]> {
    return this.providers().list();
  }

  /** 新加一个，加完马上测一次连接，把模型列表和状态一起存下。 */
  async createProvider(input: CreateProviderRequest): Promise<ProviderView | InputError> {
    return this.catchInput(async () => {
      const store = this.providers();
      const created = await store.create(input);
      const checked = (await this.check(created.id)) ?? created;
      this.changed("providers");
      return checked;
    });
  }

  /** 改完如果动了 Key 或地址，重新测一次。 */
  async updateProvider(
    id: string,
    input: UpdateProviderRequest,
  ): Promise<ProviderView | InputError | null> {
    return this.catchInput(async () => {
      const updated = await this.providers().update(id, input);
      if (!updated) return null;
      const result =
        input.apiKey !== undefined || input.baseUrl !== undefined
          ? ((await this.check(id)) ?? updated)
          : updated;
      this.changed("providers");
      return result;
    });
  }

  async deleteProvider(id: string): Promise<boolean> {
    const deleted = this.providers().delete(id);
    if (deleted) this.changed("providers");
    return deleted;
  }

  /** 测一个已保存的 Provider，结果存下来，也原样返回给页面显示。 */
  async testProvider(
    id: string,
  ): Promise<{ provider: ProviderView; result: TestProviderResponse } | null> {
    const store = this.providers();
    const target = await store.target(id);
    if (!target) return null;
    const result = await checkProvider(target);
    const provider = store.recordCheck(id, result);
    if (provider) this.changed("providers");
    return provider ? { provider, result } : null;
  }

  private async check(id: string): Promise<ProviderView | null> {
    return (await this.testProvider(id))?.provider ?? null;
  }

  // ---------------------------------------------------------------------------
  // 全局事件的连接
  // ---------------------------------------------------------------------------

  override onConnect(connection: Connection<SessionState>): void {
    connection.setState(INITIAL_SESSION);
  }

  /** 握手、心跳跟 AgentDO 一样；握手后只认 user.sync，回当前所有 agent 的状态。 */
  override onMessage(connection: Connection<SessionState>, message: WSMessage): void {
    const result = handleClientFrame(
      connection.state ?? INITIAL_SESSION,
      typeof message === "string" ? message : null,
      readProtocolPolicy(this.env.MIN_PROTOCOL_VERSION),
      Date.now(),
    );
    connection.setState(result.state);
    for (const reply of result.replies) connection.send(encodeMessage(reply));
    if (result.close) {
      connection.close(result.close.code, result.close.reason);
      return;
    }
    if (result.forward?.type === "user.sync") {
      connection.send(
        encodeMessage({ type: "user.snapshot", agents: this.accounts().activities() }),
      );
    }
  }

  /** 某类数据变了，告诉这个用户所有的连接（别的标签页、别的设备）去重新拉。 */
  private changed(topic: ChangeTopic): void {
    this.broadcastUser({ type: "user.changed", topic });
  }

  private broadcastUser(message: ServerMessage): void {
    const text = encodeMessage(message);
    for (const conn of this.getConnections<SessionState>()) {
      if (conn.state?.phase === "ready") conn.send(text);
    }
  }

  private async catchInput<T>(run: () => Promise<T>): Promise<T | InputError> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof ProviderInputError) return { inputError: e.message };
      throw e;
    }
  }
}
