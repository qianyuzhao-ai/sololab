import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AISettingsStore } from "../src/main/ai-settings.ts";
import type { NotesAISecrets } from "../src/main/notes-ai-keychain.ts";
import { createAIMessageModel } from "../src/main/notes-ai-model.ts";
import { VOICE_BUILTIN_MODELS } from "../src/shared/voice.ts";

class MemorySecrets implements NotesAISecrets {
  readonly map = new Map<string, string>();
  async read(account: string): Promise<string | undefined> {
    return this.map.get(account);
  }
  async write(account: string, value: string): Promise<void> {
    this.map.set(account, value);
  }
  async delete(account: string): Promise<void> {
    this.map.delete(account);
  }
}

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("AISettingsStore", () => {
  it("loads defaults with hasKey=false and rejects missing provider credentials", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-ai-"));
    tempDirs.push(dir);
    const store = new AISettingsStore(join(dir, "ai-settings.json"), new MemorySecrets());

    const loaded = await store.load();
    expect(loaded.providers.dashscope.hasKey).toBe(false);
    expect(loaded.providers.deepseek.hasKey).toBe(false);
    expect(loaded.notes.provider).toBe("deepseek");
    expect(loaded.voice).toEqual({ polishEnabled: true });
    expect(loaded.screenshotTranslate.provider).toBe("dashscope");
    expect(loaded.screenshotTranslate.targetLanguage).toBe("auto");

    await expect(store.resolveNotesCredentials()).rejects.toThrow("配置 API Key");
    await expect(store.resolveScreenshotTranslateCredentials()).rejects.toThrow("配置 API Key");
  });

  it("isolates keys in secrets store, blocks URL change without key, and rejects invalid inputs", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-ai-"));
    tempDirs.push(dir);
    const configPath = join(dir, "ai-settings.json");
    const secrets = new MemorySecrets();
    const store = new AISettingsStore(configPath, secrets);

    const saved = await store.save({
      provider: {
        id: "dashscope",
        baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1/",
        apiKey: "sk-dashscope-secret",
      },
    });
    expect(saved.providers.dashscope.baseURL).toBe(
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    );
    expect(saved.providers.dashscope.hasKey).toBe(true);
    expect(await readFile(configPath, "utf8")).not.toContain("sk-dashscope-secret");

    // 修改特征模型分配不丢失密钥
    await store.save({
      screenshotTranslate: {
        provider: "dashscope",
        model: "qwen-plus",
        targetLanguage: "zh-CN",
      },
    });
    const creds = await store.resolveScreenshotTranslateCredentials();
    expect(creds.apiKey).toBe("sk-dashscope-secret");
    expect(creds.model).toBe("qwen-plus");

    // 换地址但不提供新密钥时拒绝沿用旧密钥
    await expect(
      store.save({
        provider: {
          id: "dashscope",
          baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
        },
      }),
    ).rejects.toThrow("填写 API Key");

    // 非 HTTPS 或带 query 参数应拒绝
    await expect(
      store.save({
        provider: {
          id: "openai",
          baseURL: "http://api.openai.com/v1",
          apiKey: "sk-1",
        },
      }),
    ).rejects.toThrow("请检查");
    await expect(
      store.save({
        provider: {
          id: "openai",
          baseURL: "https://api.openai.com/v1?token=1",
          apiKey: "sk-1",
        },
      }),
    ).rejects.toThrow("请检查");
  });

  it("migrates legacy notes-ai.json and voice.json with keychain secrets seamlessly", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-ai-mig-"));
    tempDirs.push(dir);

    const legacyNotesPath = join(dir, "notes-ai.json");
    const legacyVoicePath = join(dir, "voice.json");
    await writeFile(
      legacyNotesPath,
      JSON.stringify({
        provider: "deepseek",
        model: "deepseek-chat",
        baseURL: "https://api.deepseek.com",
      }),
    );
    await writeFile(
      legacyVoicePath,
      JSON.stringify({
        baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
        asrModel: "qwen3-asr-flash-realtime",
        polishEnabled: true,
        polishModel: "qwen-flash",
      }),
    );

    const legacyNotesSecrets = new MemorySecrets();
    legacyNotesSecrets.map.set(
      createHash("sha256").update("deepseek\nhttps://api.deepseek.com").digest("hex"),
      "sk-legacy-notes",
    );
    const legacyVoiceSecrets = new MemorySecrets();
    legacyVoiceSecrets.map.set(
      createHash("sha256")
        .update("dashscope-voice\nhttps://dashscope.aliyuncs.com/compatible-mode/v1")
        .digest("hex"),
      "sk-legacy-voice",
    );

    const newSecrets = new MemorySecrets();
    const store = new AISettingsStore(join(dir, "ai-settings.json"), newSecrets, {
      notesConfigPath: legacyNotesPath,
      notesSecrets: legacyNotesSecrets,
      voiceConfigPath: legacyVoicePath,
      voiceSecrets: legacyVoiceSecrets,
    });

    const migrated = await store.load();
    expect(migrated.providers.deepseek.hasKey).toBe(true);
    expect(migrated.providers.dashscope.hasKey).toBe(true);
    expect(migrated.notes).toEqual({ provider: "deepseek", model: "deepseek-chat" });
    expect(migrated.voice).toEqual({
      polishEnabled: true,
    });
    expect(migrated.screenshotTranslate).toEqual({
      provider: "dashscope",
      model: "qwen-flash",
      targetLanguage: "auto",
    });

    expect((await store.resolveNotesCredentials()).apiKey).toBe("sk-legacy-notes");
    const voiceCreds = await store.resolveVoiceCredentials();
    expect(voiceCreds.apiKey).toBe("sk-legacy-voice");
    expect(voiceCreds.provider).toBe(VOICE_BUILTIN_MODELS.provider);
    expect(voiceCreds.asrModel).toBe(VOICE_BUILTIN_MODELS.asrModel);
    expect(voiceCreds.polishModel).toBe(VOICE_BUILTIN_MODELS.polishModel);
    expect((await store.resolveScreenshotTranslateCredentials()).apiKey).toBe("sk-legacy-voice");
  });

  it("ignores legacy model fields in existing ai-settings.json and resolves built-in voice models", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-ai-v1-"));
    tempDirs.push(dir);
    const configPath = join(dir, "ai-settings.json");
    const secrets = new MemorySecrets();
    secrets.map.set(
      createHash("sha256")
        .update("dashscope\nhttps://dashscope.aliyuncs.com/compatible-mode/v1")
        .digest("hex"),
      "sk-existing-dash",
    );
    await writeFile(
      configPath,
      JSON.stringify({
        providers: {
          dashscope: { baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
          deepseek: { baseURL: "https://api.deepseek.com" },
          openai: { baseURL: "https://api.openai.com/v1" },
          google: { baseURL: "https://generativelanguage.googleapis.com/v1beta" },
          xai: { baseURL: "https://api.x.ai/v1" },
          custom: { baseURL: "https://api.example.com/v1" },
        },
        notes: { provider: "deepseek", model: "deepseek-chat" },
        voice: {
          provider: "openai",
          asrModel: "qwen3-asr-flash",
          polishEnabled: false,
          polishModel: "gpt-4o-mini",
        },
        screenshotTranslate: {
          provider: "dashscope",
          model: "qwen-flash",
          targetLanguage: "auto",
        },
      }),
    );

    const store = new AISettingsStore(configPath, secrets);
    const loaded = await store.load();
    expect(loaded.voice).toEqual({ polishEnabled: false });

    const voiceCreds = await store.resolveVoiceCredentials();
    expect(voiceCreds).toEqual({
      provider: "dashscope",
      baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      asrModel: VOICE_BUILTIN_MODELS.asrModel,
      polishEnabled: false,
      polishModel: VOICE_BUILTIN_MODELS.polishModel,
      apiKey: "sk-existing-dash",
    });
  });

  it("uses chat completions endpoint for dashscope and custom providers", () => {
    const dashModel = createAIMessageModel({
      provider: "dashscope",
      model: "qwen-flash",
      baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      apiKey: "sk-test",
    });
    const customModel = createAIMessageModel({
      provider: "custom",
      model: "my-model",
      baseURL: "https://example.com/v1",
      apiKey: "sk-test",
    });
    expect((dashModel as { provider?: string }).provider).toBe("openai.chat");
    expect((customModel as { provider?: string }).provider).toBe("openai.chat");
  });

  it("clears both primary and legacy keychain entries via clearProviderKey", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-ai-clear-"));
    tempDirs.push(dir);
    const configPath = join(dir, "ai-settings.json");
    const secrets = new MemorySecrets();
    const legacyNotesSecrets = new MemorySecrets();
    const legacyVoiceSecrets = new MemorySecrets();

    const store = new AISettingsStore(configPath, secrets, {
      notesSecrets: legacyNotesSecrets,
      voiceSecrets: legacyVoiceSecrets,
    });

    await store.save({
      provider: {
        id: "deepseek",
        baseURL: "https://api.deepseek.com",
        apiKey: "sk-deepseek-primary",
      },
    });
    const deepseekAcc = createHash("sha256")
      .update("deepseek\nhttps://api.deepseek.com")
      .digest("hex");
    await legacyNotesSecrets.write(deepseekAcc, "sk-deepseek-legacy");

    const clearedDeepseek = await store.clearProviderKey("deepseek");
    expect(clearedDeepseek.providers.deepseek.hasKey).toBe(false);
    await expect(store.resolveNotesCredentials()).rejects.toThrow("配置 API Key");
    expect(legacyNotesSecrets.map.size).toBe(0);

    // 即使只存在旧语音钥匙串条目（无主钥匙串条目），clearProviderKey 也能彻底清掉。
    const legacyVoiceAcc = createHash("sha256")
      .update("dashscope-voice\nhttps://dashscope.aliyuncs.com/compatible-mode/v1")
      .digest("hex");
    await legacyVoiceSecrets.write(legacyVoiceAcc, "sk-dashscope-legacy");
    expect((await store.load()).providers.dashscope.hasKey).toBe(true);

    const clearedDashscope = await store.clearProviderKey("dashscope");
    expect(clearedDashscope.providers.dashscope.hasKey).toBe(false);
    await expect(store.resolveVoiceCredentials()).rejects.toThrow("配置 API Key");
    expect(legacyVoiceSecrets.map.size).toBe(0);
  });
});
