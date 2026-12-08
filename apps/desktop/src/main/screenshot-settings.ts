import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import {
  DEFAULT_SCREENSHOT_SHORTCUT,
  isValidScreenshotAccelerator,
  type ScreenshotSettingsInput,
} from "../shared/screenshot.ts";
import { mt } from "./i18n/index.ts";

const settingsSchema = z.object({
  enabled: z.boolean(),
  shortcut: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(isValidScreenshotAccelerator, { message: mt("screenshot.settings.invalidShortcut") }),
  saveDir: z.string().trim().min(1).max(1024).optional(),
});

export type StoredScreenshotSettings = z.infer<typeof settingsSchema>;

const DEFAULTS: StoredScreenshotSettings = {
  enabled: true,
  shortcut: DEFAULT_SCREENSHOT_SHORTCUT,
};

/** 截屏快捷键与上次下载目录配置（存在用户数据目录 JSON 中）。 */
export class ScreenshotSettingsStore {
  #saving = false;
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async load(): Promise<StoredScreenshotSettings> {
    try {
      const raw = JSON.parse(await readFile(this.#path, "utf8")) as unknown;
      return settingsSchema.parse(raw);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { ...DEFAULTS };
      }
      throw new Error(mt("screenshot.settings.readFailed"));
    }
  }

  async save(input: unknown): Promise<StoredScreenshotSettings> {
    if (this.#saving) throw new Error(mt("screenshot.settings.saving"));
    const current = await this.load().catch(() => ({ ...DEFAULTS }));
    const candidate =
      typeof input === "object" && input !== null && !Array.isArray(input)
        ? {
            ...(current.saveDir ? { saveDir: current.saveDir } : {}),
            ...(input as ScreenshotSettingsInput),
          }
        : input;
    const parsed = settingsSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new Error(mt("screenshot.settings.recordInvalid"));
    }

    this.#saving = true;
    try {
      await this.#write(parsed.data);
      return parsed.data;
    } finally {
      this.#saving = false;
    }
  }

  async updateSaveDir(saveDir: string): Promise<void> {
    const trimmed = saveDir.trim();
    if (!trimmed) return;
    const current = await this.load().catch(() => ({ ...DEFAULTS }));
    await this.#write({ ...current, saveDir: trimmed });
  }

  async #write(data: StoredScreenshotSettings): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true });
    const temp = `${this.#path}.tmp`;
    await writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await rename(temp, this.#path);
  }
}
