import { mkdtemp, readFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NotesAISettingsStore } from "../src/main/notes-ai-settings.ts";

const files: string[] = [];
afterEach(async () => {
  for (const path of files.splice(0)) {
    await unlink(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
});
async function fixture() {
  const path = join(await mkdtemp(join(tmpdir(), "notes-ai-")), "config.json");
  files.push(path);
  const secrets = new Map<string, string>();
  const store = new NotesAISettingsStore(path, {
    read: async (account) => secrets.get(account),
    write: async (account, value) => {
      secrets.set(account, value);
    },
  });
  return { path, secrets, store };
}
const config = {
  provider: "deepseek",
  model: "deepseek-flash",
  baseURL: "https://api.deepseek.com",
};

describe("笔记 AI 配置", () => {
  it("默认使用授权的模型，未设置密钥时不假装已连接", async () => {
    const { store } = await fixture();
    expect(await store.load()).toEqual({ ...config, hasKey: false });
    await expect(store.credentials()).rejects.toThrow("先在设置中配置");
  });
  it("密钥只进入密钥存储，普通配置和返回值不包含密钥", async () => {
    const { store, path, secrets } = await fixture();
    const saved = await store.save({ ...config, apiKey: "test-only-secret" });
    expect(saved).toEqual({ ...config, hasKey: true });
    expect(await readFile(path, "utf8")).not.toContain("test-only-secret");
    expect([...secrets.values()]).toEqual(["test-only-secret"]);
    await store.save({ ...config, model: "another-model" });
    expect((await store.credentials()).apiKey).toBe("test-only-secret");
  });
  it("换地址或服务商不能复用之前的密钥，失败时保留原配置", async () => {
    const { store } = await fixture();
    await store.save({ ...config, apiKey: "test-only-secret" });
    await expect(store.save({ ...config, baseURL: "https://example.com" })).rejects.toThrow(
      "填写密钥",
    );
    await expect(store.save({ ...config, provider: "openai" })).rejects.toThrow("填写密钥");
    expect(await store.load()).toEqual({ ...config, hasKey: true });
  });
  it("拒绝不安全的地址和空模型", async () => {
    const { store, secrets } = await fixture();
    for (const baseURL of [
      "http://example.com",
      "https://user:password@example.com",
      "https://example.com?key=value",
    ]) {
      await expect(store.save({ ...config, baseURL, apiKey: "test" })).rejects.toThrow("请检查");
    }
    await expect(store.save({ ...config, model: " " })).rejects.toThrow("请检查");
    expect(secrets.size).toBe(0);
  });
});
