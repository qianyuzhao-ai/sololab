import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { VoiceSettings } from "../shared/voice.ts";
import type { NotesAISecrets } from "./notes-ai-keychain.ts";

export const DEFAULT_VOICE_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1";
export const DEFAULT_VOICE_ASR_MODEL = "qwen3-asr-flash";
export const DEFAULT_VOICE_POLISH_MODEL = "qwen-flash";

const settingsSchema = z.object({
  baseURL: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  }, "API 地址必须是没有账号、查询参数或片段的 HTTPS 地址"),
  asrModel: z.string().trim().min(1).max(200),
  polishEnabled: z.boolean(),
  polishModel: z.string().trim().min(1).max(200),
});

const inputSchema = settingsSchema.extend({
  apiKey: z.string().trim().min(1).max(4096).optional(),
});

const defaults = {
  baseURL: DEFAULT_VOICE_BASE_URL,
  asrModel: DEFAULT_VOICE_ASR_MODEL,
  polishEnabled: true,
  polishModel: DEFAULT_VOICE_POLISH_MODEL,
} as const;

export type VoiceCredentials = Omit<VoiceSettings, "hasKey"> & { apiKey: string };

export class VoiceSettingsStore {
  #saving = false;
  private readonly path: string;
  private readonly secrets: NotesAISecrets;

  constructor(path: string, secrets: NotesAISecrets) {
    this.path = path;
    this.secrets = secrets;
  }

  async load(): Promise<VoiceSettings> {
    const settings = await this.config();
    return {
      ...settings,
      hasKey: Boolean(await this.secrets.read(this.account(settings.baseURL))),
    };
  }

  async save(input: unknown): Promise<VoiceSettings> {
    if (this.#saving) throw new Error("语音输入设置正在保存，请稍后再试");
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new Error("请检查 API 地址、模型名称和密钥格式");
    this.#saving = true;
    try {
      const { apiKey, ...rawSettings } = parsed.data;
      const settings = {
        ...rawSettings,
        baseURL: rawSettings.baseURL.replace(/\/+$/, ""),
      };
      const account = this.account(settings.baseURL);
      if (apiKey) await this.secrets.write(account, apiKey);
      if (!(await this.secrets.read(account))) throw new Error("请先填写 DashScope API Key");
      await mkdir(dirname(this.path), { recursive: true });
      const temp = `${this.path}.tmp`;
      await writeFile(temp, JSON.stringify(settings, null, 2), { mode: 0o600 });
      await rename(temp, this.path);
      return { ...settings, hasKey: true };
    } finally {
      this.#saving = false;
    }
  }

  async credentials(): Promise<VoiceCredentials> {
    const settings = await this.config();
    const apiKey = await this.secrets.read(this.account(settings.baseURL));
    if (!apiKey) throw new Error("请先在「偏好设置 → 语音输入」中配置 DashScope API Key");
    return { ...settings, apiKey };
  }

  private async config(): Promise<Omit<VoiceSettings, "hasKey">> {
    try {
      const parsed = settingsSchema.parse(JSON.parse(await readFile(this.path, "utf8")));
      return { ...parsed, baseURL: parsed.baseURL.replace(/\/+$/, "") };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...defaults };
      throw new Error("语音输入配置无法读取，请重新保存设置");
    }
  }

  private account(baseURL: string) {
    return createHash("sha256").update(`dashscope-voice\n${baseURL}`).digest("hex");
  }
}
