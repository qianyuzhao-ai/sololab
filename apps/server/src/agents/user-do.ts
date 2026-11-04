/**
 * UserDO：每个用户一个 Durable Object，名字就是用户 id。
 *
 * 现在放：Provider 配置（API Key 用信封加密存）。
 * 以后放：主 agent 指针、默认用户画像、agent 目录、Task 表、用量汇总。
 *
 * Worker 通过 RPC 调这里的方法。解密 Key 只在这个 DO 里发生，明文不出 DO。
 */
import type {
  CreateProviderRequest,
  ProviderView,
  TestProviderResponse,
  UpdateProviderRequest,
} from "@sololab/protocol";
import { Agent, type AgentStaticOptions } from "agents";
import { importMasterKey } from "../crypto/envelope.ts";
import { checkProvider } from "../providers/check.ts";
import { ProviderInputError, ProviderStore } from "../providers/store.ts";

/** 用户输入有问题时的返回。错误类型过不了 RPC，所以改成普通对象。 */
export type InputError = { inputError: string };

export class UserDO extends Agent<Env> {
  static override options: AgentStaticOptions = { sendIdentityOnConnect: false };

  private store?: ProviderStore;

  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private providers(): ProviderStore {
    this.store ??= new ProviderStore(this.sql.bind(this), () =>
      importMasterKey(this.env.MASTER_KEY),
    );
    return this.store;
  }

  /** 给 Worker 通过 RPC 调用，验证 UserDO 能正常工作。 */
  async ping(): Promise<{ ok: true; name: string }> {
    return { ok: true, name: this.name };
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
