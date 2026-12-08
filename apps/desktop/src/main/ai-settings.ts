import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import {
  AI_PROVIDER_DEFAULTS,
  AI_PROVIDER_IDS,
  type AIProviderConfig,
  type AIProviderId,
  type AISettings,
  SCREENSHOT_TARGET_LANGUAGES,
} from "../shared/ai.ts";
import type { NotesAISettings } from "../shared/notes-ai.ts";
import { VOICE_BUILTIN_MODELS, type VoiceSettings } from "../shared/voice.ts";
import { mt } from "./i18n/index.ts";
import type { NotesAISecrets } from "./notes-ai-keychain.ts";
import type { VoiceCredentials } from "./voice-service.ts";

const providerIdSchema = z.enum(AI_PROVIDER_IDS);
const targetLanguageSchema = z.enum(SCREENSHOT_TARGET_LANGUAGES);

const httpsUrlSchema = z.url().refine(
  (value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  },
  { message: mt("ai.invalidUrl") },
);

const modelNameSchema = z.string().trim().min(1).max(200);
const apiKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((value) => !/[\r\n\0]/.test(value), { message: mt("ai.invalidApiKey") });

const storedProviderSchema = z.object({
  baseURL: httpsUrlSchema,
});

const storedConfigSchema = z.object({
  providers: z.object({
    dashscope: storedProviderSchema,
    deepseek: storedProviderSchema,
    openai: storedProviderSchema,
    google: storedProviderSchema,
    xai: storedProviderSchema,
    custom: storedProviderSchema,
  }),
  notes: z.object({
    provider: providerIdSchema,
    model: modelNameSchema,
  }),
  voice: z.object({
    polishEnabled: z.boolean(),
  }),
  screenshotTranslate: z.object({
    provider: providerIdSchema,
    model: modelNameSchema,
    targetLanguage: targetLanguageSchema,
  }),
});

type StoredAIConfig = z.infer<typeof storedConfigSchema>;

const providerInputSchema = z.object({
  id: providerIdSchema,
  baseURL: httpsUrlSchema,
  apiKey: apiKeySchema.optional(),
});

const providersMapInputSchema = z.object({
  dashscope: providerInputSchema.omit({ id: true }).optional(),
  deepseek: providerInputSchema.omit({ id: true }).optional(),
  openai: providerInputSchema.omit({ id: true }).optional(),
  google: providerInputSchema.omit({ id: true }).optional(),
  xai: providerInputSchema.omit({ id: true }).optional(),
  custom: providerInputSchema.omit({ id: true }).optional(),
});

const settingsInputSchema = z
  .object({
    provider: providerInputSchema.optional(),
    providers: providersMapInputSchema.optional(),
    notes: storedConfigSchema.shape.notes.optional(),
    voice: storedConfigSchema.shape.voice.optional(),
    screenshotTranslate: storedConfigSchema.shape.screenshotTranslate.optional(),
  })
  .refine(
    (value) =>
      Boolean(
        value.provider ||
          value.providers ||
          value.notes ||
          value.voice ||
          value.screenshotTranslate,
      ),
    { message: mt("ai.emptyUpdate") },
  );

const legacyNotesSchema = z.object({
  provider: z.enum(["openai", "google", "xai", "deepseek"]),
  model: modelNameSchema,
  baseURL: httpsUrlSchema,
});

const legacyVoiceSchema = z.object({
  baseURL: httpsUrlSchema,
  asrModel: modelNameSchema,
  polishEnabled: z.boolean(),
  polishModel: modelNameSchema,
});

export type LegacyMigrationSources = {
  notesConfigPath?: string;
  notesSecrets?: NotesAISecrets;
  voiceConfigPath?: string;
  voiceSecrets?: NotesAISecrets;
};

export type AIResolvedCredentials = {
  provider: AIProviderId;
  model: string;
  baseURL: string;
  apiKey: string;
};

function normalizeBaseURL(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function createDefaultConfig(): StoredAIConfig {
  return {
    providers: {
      dashscope: { baseURL: AI_PROVIDER_DEFAULTS.dashscope.baseURL },
      deepseek: { baseURL: AI_PROVIDER_DEFAULTS.deepseek.baseURL },
      openai: { baseURL: AI_PROVIDER_DEFAULTS.openai.baseURL },
      google: { baseURL: AI_PROVIDER_DEFAULTS.google.baseURL },
      xai: { baseURL: AI_PROVIDER_DEFAULTS.xai.baseURL },
      custom: { baseURL: AI_PROVIDER_DEFAULTS.custom.baseURL },
    },
    notes: {
      provider: "deepseek",
      model: AI_PROVIDER_DEFAULTS.deepseek.defaultNotesModel,
    },
    voice: {
      polishEnabled: true,
    },
    screenshotTranslate: {
      provider: "dashscope",
      model: AI_PROVIDER_DEFAULTS.dashscope.defaultTranslateModel,
      targetLanguage: "auto",
    },
  };
}

/**
 * 统一管理「笔记 AI」「语音输入」「截屏翻译」的服务商连接与模型分配。
 * 密钥仅存入 macOS 钥匙串（按服务商与规范化后的 HTTPS 地址隔离），普通 JSON 文件不存密钥。
 */
export class AISettingsStore {
  #saving = false;
  readonly #path: string;
  readonly #secrets: NotesAISecrets;
  readonly #legacy: LegacyMigrationSources;

  constructor(path: string, secrets: NotesAISecrets, legacy: LegacyMigrationSources = {}) {
    this.#path = path;
    this.#secrets = secrets;
    this.#legacy = legacy;
  }

  async load(): Promise<AISettings> {
    const config = await this.#readConfig();
    const entries = await Promise.all(
      AI_PROVIDER_IDS.map(async (id) => {
        const baseURL = config.providers[id].baseURL;
        const hasKey = Boolean(await this.#readKey(id, baseURL));
        return [id, { id, baseURL, hasKey } satisfies AIProviderConfig] as const;
      }),
    );
    return {
      providers: Object.fromEntries(entries) as Record<AIProviderId, AIProviderConfig>,
      notes: config.notes,
      voice: config.voice,
      screenshotTranslate: config.screenshotTranslate,
    };
  }

  async save(input: unknown): Promise<AISettings> {
    if (this.#saving) throw new Error(mt("ai.saving"));
    const parsed = settingsInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(mt("ai.invalidInput"));
    }

    this.#saving = true;
    try {
      const current = await this.#readConfig();
      const next: StoredAIConfig = {
        providers: { ...current.providers },
        notes: parsed.data.notes ?? current.notes,
        voice: parsed.data.voice ?? current.voice,
        screenshotTranslate: parsed.data.screenshotTranslate ?? current.screenshotTranslate,
      };

      const providerUpdates: Array<{
        id: AIProviderId;
        baseURL: string;
        apiKey?: string;
      }> = [];

      if (parsed.data.provider) {
        providerUpdates.push(parsed.data.provider);
      }
      if (parsed.data.providers) {
        for (const id of AI_PROVIDER_IDS) {
          const item = parsed.data.providers[id];
          if (item) {
            providerUpdates.push({ id, ...item });
          }
        }
      }

      for (const update of providerUpdates) {
        const baseURL = normalizeBaseURL(update.baseURL);
        if (update.apiKey) {
          await this.#secrets.write(this.#account(update.id, baseURL), update.apiKey);
        }
        const existingKey = await this.#readKey(update.id, baseURL);
        if (!existingKey) {
          const label = AI_PROVIDER_DEFAULTS[update.id].label;
          throw new Error(mt("ai.keyRequiredForUrl", { label }));
        }
        next.providers[update.id] = { baseURL };
      }

      await this.#writeConfig(next);
      return await this.load();
    } finally {
      this.#saving = false;
    }
  }

  async clearProviderKey(provider: AIProviderId): Promise<AISettings> {
    if (this.#saving) throw new Error(mt("ai.saving"));
    const parsedProvider = providerIdSchema.safeParse(provider);
    if (!parsedProvider.success) {
      throw new Error(mt("ai.unknownProvider", { provider: String(provider) }));
    }

    this.#saving = true;
    try {
      const current = await this.#readConfig();
      const baseURL = normalizeBaseURL(current.providers[parsedProvider.data].baseURL);
      await this.#secrets.delete?.(this.#account(parsedProvider.data, baseURL));

      // 顺手清理旧版迁移前留在钥匙串里的备用条目，免得清除后又从兜底逻辑读出来。
      if (
        this.#legacy.notesSecrets?.delete &&
        (parsedProvider.data === "deepseek" ||
          parsedProvider.data === "openai" ||
          parsedProvider.data === "google" ||
          parsedProvider.data === "xai")
      ) {
        await Promise.all([
          this.#legacy.notesSecrets
            .delete(this.#account(parsedProvider.data, baseURL))
            .catch(() => {}),
          this.#legacy.notesSecrets
            .delete(this.#account(parsedProvider.data, `${baseURL}/`))
            .catch(() => {}),
        ]);
      }

      if (this.#legacy.voiceSecrets?.delete && parsedProvider.data === "dashscope") {
        await Promise.all([
          this.#legacy.voiceSecrets.delete(this.#legacyVoiceAccount(baseURL)).catch(() => {}),
          this.#legacy.voiceSecrets.delete(this.#legacyVoiceAccount(`${baseURL}/`)).catch(() => {}),
        ]);
      }

      return await this.load();
    } finally {
      this.#saving = false;
    }
  }

  async resolveProviderCredentials(
    provider: AIProviderId,
  ): Promise<{ provider: AIProviderId; baseURL: string; apiKey: string }> {
    const config = await this.#readConfig();
    const baseURL = config.providers[provider].baseURL;
    const apiKey = await this.#readKey(provider, baseURL);
    if (!apiKey) {
      const label = AI_PROVIDER_DEFAULTS[provider].label;
      throw new Error(mt("ai.configureKeyFirst", { label }));
    }
    return { provider, baseURL, apiKey };
  }

  async resolveNotesCredentials(): Promise<AIResolvedCredentials> {
    const config = await this.#readConfig();
    const creds = await this.resolveProviderCredentials(config.notes.provider);
    return { ...creds, model: config.notes.model };
  }

  async resolveVoiceCredentials(): Promise<VoiceCredentials & { provider: AIProviderId }> {
    const config = await this.#readConfig();
    const creds = await this.resolveProviderCredentials(VOICE_BUILTIN_MODELS.provider);
    return {
      provider: creds.provider,
      baseURL: creds.baseURL,
      asrModel: VOICE_BUILTIN_MODELS.asrModel,
      polishEnabled: config.voice.polishEnabled,
      polishModel: VOICE_BUILTIN_MODELS.polishModel,
      apiKey: creds.apiKey,
    };
  }

  async resolveScreenshotTranslateCredentials(): Promise<AIResolvedCredentials> {
    const config = await this.#readConfig();
    const creds = await this.resolveProviderCredentials(config.screenshotTranslate.provider);
    return { ...creds, model: config.screenshotTranslate.model };
  }

  /** 兼容旧语音模块读取 `voice.settings()`。 */
  async loadVoiceCompat(): Promise<VoiceSettings> {
    const config = await this.#readConfig();
    const provider = VOICE_BUILTIN_MODELS.provider;
    const baseURL = config.providers[provider].baseURL;
    return {
      baseURL,
      asrModel: VOICE_BUILTIN_MODELS.asrModel,
      polishEnabled: config.voice.polishEnabled,
      polishModel: VOICE_BUILTIN_MODELS.polishModel,
      hasKey: Boolean(await this.#readKey(provider, baseURL)),
    };
  }

  /** 兼容旧笔记 AI 模块读取 `notesAI.settings()`。 */
  async loadNotesCompat(): Promise<NotesAISettings> {
    const config = await this.#readConfig();
    const provider = config.notes.provider;
    const baseURL = config.providers[provider].baseURL;
    const compatProvider =
      provider === "openai" ||
      provider === "google" ||
      provider === "xai" ||
      provider === "deepseek"
        ? provider
        : "openai";
    return {
      provider: compatProvider,
      model: config.notes.model,
      baseURL,
      hasKey: Boolean(await this.#readKey(provider, baseURL)),
    };
  }

  async #readConfig(): Promise<StoredAIConfig> {
    try {
      const raw = JSON.parse(await readFile(this.#path, "utf8")) as unknown;
      const parsed = storedConfigSchema.parse(raw);
      return this.#normalizeStoredConfig(parsed);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return await this.#migrateFromLegacy();
      }
      throw new Error(mt("ai.readFailed"));
    }
  }

  #normalizeStoredConfig(config: StoredAIConfig): StoredAIConfig {
    const providers = { ...config.providers };
    for (const id of AI_PROVIDER_IDS) {
      providers[id] = { baseURL: normalizeBaseURL(providers[id].baseURL) };
    }
    return { ...config, providers };
  }

  async #writeConfig(config: StoredAIConfig): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true });
    const temp = `${this.#path}.tmp`;
    await writeFile(temp, JSON.stringify(this.#normalizeStoredConfig(config), null, 2), {
      mode: 0o600,
    });
    await rename(temp, this.#path);
  }

  async #migrateFromLegacy(): Promise<StoredAIConfig> {
    const config = createDefaultConfig();
    let migratedAny = false;
    let migratedNotesProvider: AIProviderId | undefined;
    let migratedNotesHasKey = false;
    let migratedVoiceHasKey = false;

    if (this.#legacy.notesConfigPath) {
      const rawNotes = await this.#tryReadJson(this.#legacy.notesConfigPath);
      const parsedNotes = legacyNotesSchema.safeParse(rawNotes);
      if (parsedNotes.success) {
        migratedAny = true;
        const { provider, model, baseURL: rawBaseURL } = parsedNotes.data;
        const baseURL = normalizeBaseURL(rawBaseURL);
        config.providers[provider] = { baseURL };
        config.notes = { provider, model };
        migratedNotesProvider = provider;

        if (this.#legacy.notesSecrets) {
          const oldKey =
            (await this.#tryReadSecret(
              this.#legacy.notesSecrets,
              this.#account(provider, rawBaseURL),
            )) ??
            (await this.#tryReadSecret(
              this.#legacy.notesSecrets,
              this.#account(provider, baseURL),
            ));
          if (oldKey) {
            migratedNotesHasKey = true;
            await this.#secrets.write(this.#account(provider, baseURL), oldKey).catch(() => {});
          }
        }
      }
    }

    if (this.#legacy.voiceConfigPath) {
      const rawVoice = await this.#tryReadJson(this.#legacy.voiceConfigPath);
      const parsedVoice = legacyVoiceSchema.safeParse(rawVoice);
      if (parsedVoice.success) {
        migratedAny = true;
        const { baseURL: rawBaseURL, polishEnabled } = parsedVoice.data;
        const baseURL = normalizeBaseURL(rawBaseURL);
        config.providers.dashscope = { baseURL };
        config.voice = {
          polishEnabled,
        };

        if (this.#legacy.voiceSecrets) {
          const oldKey =
            (await this.#tryReadSecret(
              this.#legacy.voiceSecrets,
              this.#legacyVoiceAccount(baseURL),
            )) ??
            (await this.#tryReadSecret(
              this.#legacy.voiceSecrets,
              this.#legacyVoiceAccount(rawBaseURL),
            ));
          if (oldKey) {
            migratedVoiceHasKey = true;
            await this.#secrets.write(this.#account("dashscope", baseURL), oldKey).catch(() => {});
          }
        }
      }
    }

    if (migratedVoiceHasKey) {
      config.screenshotTranslate = {
        provider: "dashscope",
        model: AI_PROVIDER_DEFAULTS.dashscope.defaultTranslateModel,
        targetLanguage: "auto",
      };
    } else if (migratedNotesProvider && migratedNotesHasKey) {
      config.screenshotTranslate = {
        provider: migratedNotesProvider,
        model: config.notes.model,
        targetLanguage: "auto",
      };
    }

    if (migratedAny) {
      await this.#writeConfig(config).catch(() => {});
    }

    return config;
  }

  async #tryReadJson(path: string): Promise<unknown> {
    try {
      return JSON.parse(await readFile(path, "utf8")) as unknown;
    } catch {
      return undefined;
    }
  }

  async #tryReadSecret(secrets: NotesAISecrets, account: string): Promise<string | undefined> {
    try {
      return await secrets.read(account);
    } catch {
      return undefined;
    }
  }

  async #readKey(provider: AIProviderId, baseURL: string): Promise<string | undefined> {
    const normalized = normalizeBaseURL(baseURL);
    const direct = await this.#secrets.read(this.#account(provider, normalized));
    if (direct) return direct;

    // 兜底查询迁移前钥匙串，确保旧版升级或钥匙串未转存时也能无感读取。
    if (
      this.#legacy.notesSecrets &&
      (provider === "deepseek" ||
        provider === "openai" ||
        provider === "google" ||
        provider === "xai")
    ) {
      const legacyNotes =
        (await this.#tryReadSecret(
          this.#legacy.notesSecrets,
          this.#account(provider, normalized),
        )) ??
        (await this.#tryReadSecret(
          this.#legacy.notesSecrets,
          this.#account(provider, `${normalized}/`),
        ));
      if (legacyNotes) return legacyNotes;
    }

    if (this.#legacy.voiceSecrets && provider === "dashscope") {
      const legacyVoice =
        (await this.#tryReadSecret(
          this.#legacy.voiceSecrets,
          this.#legacyVoiceAccount(normalized),
        )) ??
        (await this.#tryReadSecret(
          this.#legacy.voiceSecrets,
          this.#legacyVoiceAccount(`${normalized}/`),
        ));
      if (legacyVoice) return legacyVoice;
    }

    return undefined;
  }

  #account(provider: string, baseURL: string): string {
    return createHash("sha256").update(`${provider}\n${baseURL}`).digest("hex");
  }

  #legacyVoiceAccount(baseURL: string): string {
    return createHash("sha256").update(`dashscope-voice\n${baseURL}`).digest("hex");
  }
}
