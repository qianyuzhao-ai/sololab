import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { NotesAISettings } from "../shared/notes-ai.ts";
import { mt } from "./i18n/index.ts";
import type { NotesAISecrets } from "./notes-ai-keychain.ts";

const settingsSchema = z.object({
  provider: z.enum(["openai", "google", "xai", "deepseek"]),
  model: z.string().trim().min(1).max(200),
  baseURL: z.url().refine(
    (value) => {
      const url = new URL(value);
      return (
        url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash
      );
    },
    { message: mt("ai.invalidUrl") },
  ),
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
    if (this.#saving) throw new Error(mt("notesAi.settingsSaving"));
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new Error(mt("notesAi.settingsInvalid"));
    this.#saving = true;
    try {
      const { apiKey, ...settings } = parsed.data;
      const account = this.account(settings);
      if (apiKey) await this.secrets.write(account, apiKey);
      if (!(await this.secrets.read(account))) throw new Error(mt("notesAi.settingsKeyRequired"));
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
    if (!apiKey) throw new Error(mt("notesAi.settingsNotConfigured"));
    return { ...settings, apiKey };
  }

  private async config() {
    try {
      return settingsSchema.parse(JSON.parse(await readFile(this.path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults;
      throw new Error(mt("notesAi.settingsReadFailed"));
    }
  }

  private account(settings: { provider: string; baseURL: string }) {
    // 密钥与服务商及完整地址绑定，切换地址不能悄悄沿用旧密钥。
    return createHash("sha256").update(`${settings.provider}\n${settings.baseURL}`).digest("hex");
  }
}
