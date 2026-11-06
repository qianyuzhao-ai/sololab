/**
 * Provider 的存取：建表、增删改查、默认 Provider 规则、Key 加解密。
 *
 * 跑在 UserDO 里，用 DO 自带的 SQLite。为了能单独测试，SQL 执行函数从外面传进来：
 * DO 里传 this.sql，测试里传一个基于 node:sqlite 的同样签名的函数。
 * 一个 UserDO 只装一个用户的数据，所以查询里不需要再写 user_id。
 */
import type {
  ModelVerification,
  ProviderKind,
  ProviderModel,
  ProviderView,
  SaveProviderModel,
  TestProviderResponse,
} from "@sololab/protocol";
import {
  createWrappedDek,
  decryptSecret,
  encryptSecret,
  keyHint,
  unwrapDek,
} from "../crypto/envelope.ts";
import { KIND_LABEL, normalizeBaseUrl, type ProviderTarget } from "./check.ts";

import { officialModel } from "./official-models.ts";

type SqlValue = string | number | boolean | null;
export type Sql = <T = Record<string, SqlValue>>(
  strings: TemplateStringsArray,
  ...values: SqlValue[]
) => T[];

/** 用户输入有问题，接口返回 400。 */
export class ProviderInputError extends Error {}

interface ProviderRow {
  id: string;
  kind: ProviderKind;
  name: string;
  base_url: string | null;
  key_cipher: string;
  key_hint: string;
  models_json: string;
  default_model: string | null;
  is_default: number;
  status: ProviderView["status"];
  last_error: ProviderView["lastError"];
  created_at: number;
}

export interface CreateInput {
  kind: ProviderKind;
  name?: string;
  baseUrl?: string;
  apiKey: string;
  defaultModel?: string;
}

export interface UpdateInput {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  defaultModel?: string | null;
  isDefault?: true;
}

function toView(row: ProviderRow): ProviderView {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    baseUrl: row.base_url,
    keyHint: row.key_hint,
    models: JSON.parse(row.models_json) as string[],
    defaultModel: row.default_model,
    isDefault: row.is_default === 1,
    status: row.status,
    lastError: row.last_error,
    createdAt: row.created_at,
  };
}

export class ProviderStore {
  private migrated = false;
  private readonly sql: Sql;
  /** 读主密钥。只在真的要加解密时才调用。 */
  private readonly masterKey: () => Promise<CryptoKey>;
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(
    sql: Sql,
    masterKey: () => Promise<CryptoKey>,
    now: () => number = Date.now,
    newId: () => string = () => crypto.randomUUID(),
  ) {
    this.sql = sql;
    this.masterKey = masterKey;
    this.now = now;
    this.newId = newId;
  }

  private migrate(): void {
    if (this.migrated) return;
    // 这个用户的数据密钥（被主密钥加密过），只有一行。
    this.sql`CREATE TABLE IF NOT EXISTS user_secrets (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      dek TEXT NOT NULL
    )`;
    this.sql`CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      base_url TEXT,
      key_cipher TEXT NOT NULL,
      key_hint TEXT NOT NULL,
      models_json TEXT NOT NULL DEFAULT '[]',
      default_model TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'unknown',
      last_error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`;
    this.sql`CREATE TABLE IF NOT EXISTS provider_models (
      provider_id TEXT NOT NULL, model_id TEXT NOT NULL,
      original_json TEXT, override_json TEXT,
      PRIMARY KEY (provider_id, model_id)
    )`;
    this.sql`CREATE TABLE IF NOT EXISTS provider_model_checks (
      provider_id TEXT NOT NULL, model_id TEXT NOT NULL, result_json TEXT NOT NULL,
      PRIMARY KEY(provider_id,model_id)
    )`;
    this.migrated = true;
  }

  /** 这个用户的 DEK。第一次用时生成并存起来。 */
  async encryptionKey(): Promise<CryptoKey> {
    this.migrate();
    const master = await this.masterKey();
    const row = this.sql<{ dek: string }>`SELECT dek FROM user_secrets WHERE id = 1`[0];
    if (row) return unwrapDek(master, row.dek);
    const wrapped = await createWrappedDek(master);
    this.sql`INSERT INTO user_secrets (id, dek) VALUES (1, ${wrapped})`;
    return unwrapDek(master, wrapped);
  }

  private row(id: string): ProviderRow | undefined {
    this.migrate();
    return this.sql<ProviderRow>`SELECT * FROM providers WHERE id = ${id}`[0];
  }

  list(): ProviderView[] {
    this.migrate();
    return this.sql<ProviderRow>`SELECT * FROM providers ORDER BY created_at, id`.map((row) =>
      this.view(row),
    );
  }

  get(id: string): ProviderView | null {
    const row = this.row(id);
    return row ? this.view(row) : null;
  }

  private view(row: ProviderRow): ProviderView {
    const modelDetails = this.sql<{ original_json: string | null; override_json: string | null }>`
      SELECT original_json, override_json FROM provider_models WHERE provider_id = ${row.id}`.flatMap(
      (entry) => {
        const original = entry.original_json ? JSON.parse(entry.original_json) : null;
        const override = entry.override_json ? JSON.parse(entry.override_json) : null;
        return original || override
          ? ([{ ...original, ...override, overridden: !!override }] as ProviderModel[])
          : [];
      },
    );
    const view = toView(row);
    const byId = new Map(modelDetails.map((m) => [m.id, m]));
    const merged = view.models.flatMap((id) => {
      const official = row.kind === "deepseek" ? officialModel(id) : null;
      const stored = byId.get(id);
      return official || stored ? [{ ...official, ...stored } as ProviderModel] : [];
    });
    const modelChecks = this.sql<{
      result_json: string;
    }>`SELECT result_json FROM provider_model_checks WHERE provider_id=${row.id}`.map(
      (r) => JSON.parse(r.result_json) as ModelVerification,
    );
    return { ...view, modelDetails: merged, modelChecks };
  }

  recordVerification(id: string, result: ModelVerification) {
    this.migrate();
    this
      .sql`INSERT INTO provider_model_checks(provider_id,model_id,result_json) VALUES(${id},${result.model},${JSON.stringify(result)})
      ON CONFLICT(provider_id,model_id) DO UPDATE SET result_json=excluded.result_json`;
  }

  saveModel(id: string, input: SaveProviderModel): ProviderView | null {
    const row = this.row(id);
    if (!row) return null;
    const models: string[] = JSON.parse(row.models_json);
    if (row.kind !== "openai_compatible" && !models.includes(input.id)) {
      throw new ProviderInputError("官方服务商只能编辑已有模型的资料");
    }
    const value: ProviderModel = { ...input, source: "manual", checkedAt: this.now() };
    this.sql`INSERT INTO provider_models (provider_id, model_id, override_json)
      VALUES (${id}, ${input.id}, ${JSON.stringify(value)})
      ON CONFLICT(provider_id, model_id) DO UPDATE SET override_json=excluded.override_json`;
    if (!models.includes(input.id)) {
      models.push(input.id);
      this
        .sql`UPDATE providers SET models_json=${JSON.stringify(models)}, updated_at=${this.now()} WHERE id=${id}`;
    }
    return this.get(id);
  }

  async create(input: CreateInput): Promise<ProviderView> {
    this.migrate();
    const baseUrl = this.checkBaseUrl(input.kind, input.baseUrl);
    const dek = await this.encryptionKey();
    const id = this.newId();
    const now = this.now();
    // 第一个加的自动成为默认。
    const first = this.sql<{ n: number }>`SELECT COUNT(*) AS n FROM providers`[0]?.n === 0;
    this.sql`INSERT INTO providers
      (id, kind, name, base_url, key_cipher, key_hint, default_model, is_default, created_at, updated_at)
      VALUES (${id}, ${input.kind}, ${input.name?.trim() || KIND_LABEL[input.kind]}, ${baseUrl},
        ${await encryptSecret(dek, input.apiKey.trim())}, ${keyHint(input.apiKey)},
        ${input.defaultModel ?? null}, ${first ? 1 : 0}, ${now}, ${now})`;
    return this.get(id) as ProviderView;
  }

  async update(id: string, input: UpdateInput): Promise<ProviderView | null> {
    const row = this.row(id);
    if (!row) return null;
    const now = this.now();
    if (input.name !== undefined) {
      this
        .sql`UPDATE providers SET name = ${input.name.trim()}, updated_at = ${now} WHERE id = ${id}`;
    }
    if (input.baseUrl !== undefined) {
      const baseUrl = this.checkBaseUrl(row.kind, input.baseUrl);
      this.sql`UPDATE provider_models SET original_json=NULL WHERE provider_id=${id}`;
      this.sql`DELETE FROM provider_model_checks WHERE provider_id=${id}`;
      // 地址变了，之前的测试结果作废。
      this.sql`UPDATE providers SET base_url = ${baseUrl}, status = 'unknown', last_error = NULL,
        updated_at = ${now} WHERE id = ${id}`;
    }
    if (input.apiKey !== undefined) {
      this.sql`DELETE FROM provider_model_checks WHERE provider_id=${id}`;
      const cipher = await encryptSecret(await this.encryptionKey(), input.apiKey.trim());
      this.sql`UPDATE providers SET key_cipher = ${cipher}, key_hint = ${keyHint(input.apiKey)},
        status = 'unknown', last_error = NULL, updated_at = ${now} WHERE id = ${id}`;
    }
    if (input.defaultModel !== undefined) {
      this.sql`UPDATE providers SET default_model = ${input.defaultModel}, updated_at = ${now}
        WHERE id = ${id}`;
    }
    if (input.isDefault) {
      // 默认只能有一个：先全部取消，再设这个。
      this.sql`UPDATE providers SET is_default = 0 WHERE is_default = 1`;
      this.sql`UPDATE providers SET is_default = 1, updated_at = ${now} WHERE id = ${id}`;
    }
    return this.get(id);
  }

  delete(id: string): boolean {
    const row = this.row(id);
    if (!row) return false;
    this.sql`DELETE FROM provider_model_checks WHERE provider_id = ${id}`;
    this.sql`DELETE FROM provider_models WHERE provider_id = ${id}`;
    this.sql`DELETE FROM providers WHERE id = ${id}`;
    if (row.is_default === 1) {
      // 删掉的是默认的，就让剩下最早加的那个接班。
      const next = this.sql<{
        id: string;
      }>`SELECT id FROM providers ORDER BY created_at, id LIMIT 1`[0];
      if (next) this.sql`UPDATE providers SET is_default = 1 WHERE id = ${next.id}`;
    }
    return true;
  }

  /** 解密出 Key，拿去测试连接或调模型。只在服务端内部用，绝不返回给客户端。 */
  async target(id: string): Promise<ProviderTarget | null> {
    const row = this.row(id);
    if (!row) return null;
    const apiKey = await decryptSecret(await this.encryptionKey(), row.key_cipher);
    return { kind: row.kind, baseUrl: row.base_url, apiKey };
  }

  /** 记下测试连接的结果。成功时更新模型列表；默认模型不在新列表里就换成第一个。 */
  recordCheck(id: string, result: TestProviderResponse): ProviderView | null {
    const row = this.row(id);
    if (!row) return null;
    const now = this.now();
    if (result.ok) {
      const manual = this.sql<{
        model_id: string;
      }>`SELECT model_id FROM provider_models WHERE provider_id=${id} AND override_json IS NOT NULL`;
      const models = [...new Set([...result.models, ...manual.map((m) => m.model_id)])].sort();
      const keep = row.default_model && models.includes(row.default_model);
      const defaultModel = keep ? row.default_model : (models[0] ?? null);
      for (const model of result.modelDetails ?? []) {
        this.sql`INSERT INTO provider_models (provider_id,model_id,original_json)
          VALUES (${id},${model.id},${JSON.stringify(model)})
          ON CONFLICT(provider_id,model_id) DO UPDATE SET original_json=excluded.original_json`;
      }
      this.sql`UPDATE providers SET status = 'ok', last_error = NULL,
        models_json = ${JSON.stringify(models)}, default_model = ${defaultModel},
        updated_at = ${now} WHERE id = ${id}`;
    } else {
      this.sql`UPDATE providers SET status = 'failed', last_error = ${result.error},
        updated_at = ${now} WHERE id = ${id}`;
    }
    return this.get(id);
  }

  /** 中转站必须有合法的 https 地址；官方厂商不存地址。 */
  private checkBaseUrl(kind: ProviderKind, input: string | undefined): string | null {
    if (kind !== "openai_compatible") return null;
    const url = input ? normalizeBaseUrl(input) : null;
    if (!url) throw new ProviderInputError("Base URL 要以 https:// 开头");
    return url;
  }
}
