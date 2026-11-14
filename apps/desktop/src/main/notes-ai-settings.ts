import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { NotesAISettings } from "../shared/notes-ai.ts";
import type { NotesAISecrets } from "./notes-ai-keychain.ts";

const settingsSchema = z.object({
  provider: z.enum(["openai", "google", "xai", "deepseek"]),
  model: z.string().trim().min(1).max(200),
  baseURL: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  }, "API 地址必须是没有账号、查询参数或片段的 HTTPS 地址"),
});
const inputSchema = settingsSchema.extend({
  apiKey: z.string().trim().min(1).max(4096).optional(),
});
const defaults = {
  provider: "deepseek",
  model: "deepseek-flash",
  baseURL: "https://api.deepseek.com",
} as const;

export class NotesAISettingsStore {
  #saving = false;
  private readonly path: string;
  private readonly secrets: NotesAISecrets;
  constructor(path: string, secrets: NotesAISecrets) {
    this.path = path;
    this.secrets = secrets;
  }

  async load(): Promise<NotesAISettings> {
    const settings = await this.config();
    return { ...settings, hasKey: Boolean(await this.secrets.read(this.account(settings))) };
  }

  async save(input: unknown): Promise<NotesAISettings> {
    if (this.#saving) throw new Error("笔记 AI 设置正在保存，请稍后再试");
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new Error("请检查服务商、模型 ID、HTTPS 地址和密钥格式");
    this.#saving = true;
    try {
      const { apiKey, ...settings } = parsed.data;
      const account = this.account(settings);
      if (apiKey) await this.secrets.write(account, apiKey);
      if (!(await this.secrets.read(account))) throw new Error("请为这个服务商和 API 地址填写密钥");
      await mkdir(dirname(this.path), { recursive: true });
      const temp = `${this.path}.tmp`;
      await writeFile(temp, JSON.stringify(settings, null, 2), { mode: 0o600 });
      await rename(temp, this.path);
      return { ...settings, hasKey: true };
    } finally {
      this.#saving = false;
    }
  }

  async credentials() {
    const settings = await this.config();
    const apiKey = await this.secrets.read(this.account(settings));
    if (!apiKey) throw new Error("请先在设置中配置笔记 AI");
    return { ...settings, apiKey };
  }

  private async config() {
    try {
      return settingsSchema.parse(JSON.parse(await readFile(this.path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults;
      throw new Error("笔记 AI 配置无法读取，请重新保存设置");
    }
  }

  private account(settings: { provider: string; baseURL: string }) {
    // 密钥与服务商及完整地址绑定，切换地址不能悄悄沿用旧密钥。
    return createHash("sha256").update(`${settings.provider}\n${settings.baseURL}`).digest("hex");
  }
}
