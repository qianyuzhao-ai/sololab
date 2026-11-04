/**
 * UserDO：每个用户一个 Durable Object，名字就是用户 id。
 *
 * 现在放：Provider 配置（API Key 用信封加密存）、「关于你」、agent 目录、主 agent 指针。
 * 以后放：Task 表、用量汇总。
 *
 * Worker 通过 RPC 调这里的方法。解密 Key 只在这个 DO 里发生，明文不出 DO。
 */
import type {
  AgentView,
  CreateAgentRequest,
  CreateProviderRequest,
  OnboardingState,
  ProviderView,
  TestProviderResponse,
  UpdateProviderRequest,
  UserProfile,
} from "@sololab/protocol";
import { Agent, type AgentStaticOptions } from "agents";
import { importMasterKey } from "../crypto/envelope.ts";
import { checkProvider, type ProviderTarget } from "../providers/check.ts";
import { ProviderInputError, ProviderStore } from "../providers/store.ts";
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
    return this.accounts().setProfile(profile);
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
    return this.accounts().createAgent({ name: input.name, color: input.color });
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
      return (await this.check(created.id)) ?? created;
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
      if (input.apiKey !== undefined || input.baseUrl !== undefined) {
        return (await this.check(id)) ?? updated;
      }
      return updated;
    });
  }

  async deleteProvider(id: string): Promise<boolean> {
    return this.providers().delete(id);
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
    return provider ? { provider, result } : null;
  }

  private async check(id: string): Promise<ProviderView | null> {
    return (await this.testProvider(id))?.provider ?? null;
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
