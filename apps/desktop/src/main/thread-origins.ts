/**
 * 记每个 Coding 会话是谁发起的：人（界面），还是以后的 personal agent。
 *
 * V1 只有「人」这一种，界面上也先不显示。现在就记，是为了以后 personal agent 调 ACP Agent 时，
 * 已有的会话不用补数据。存在应用数据目录的一个 JSON 文件里，写的时候先写临时文件再改名，不会写坏。
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export type ThreadOrigin = "user" | "agent";

type Entry = { origin: ThreadOrigin; createdAt: string };

export class ThreadOrigins {
  readonly #file: string;
  #entries: Promise<Record<string, Entry>> | undefined;
  /** 写入排队，一次只写一个。 */
  #writes: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  async get(threadId: string): Promise<ThreadOrigin | undefined> {
    return (await this.#load())[threadId]?.origin;
  }

  /** 已经记过的不覆盖：发起方以第一次为准。 */
  record(threadId: string, origin: ThreadOrigin): Promise<void> {
    const run = this.#writes.then(async () => {
      const entries = await this.#load();
      if (entries[threadId]) return;
      entries[threadId] = { origin, createdAt: new Date().toISOString() };
      await this.#persist(entries);
    });
    this.#writes = run.catch(() => {});
    return run;
  }

  /** 删除指定会话的发起方记录。 */
  delete(threadId: string): Promise<void> {
    const trimmed = threadId.trim();
    if (!trimmed) return Promise.resolve();
    const run = this.#writes.then(async () => {
      const entries = await this.#load();
      if (!(trimmed in entries)) return;
      delete entries[trimmed];
      await this.#persist(entries);
    });
    this.#writes = run.catch(() => {});
    return run;
  }

  async #persist(entries: Record<string, Entry>): Promise<void> {
    await mkdir(dirname(this.#file), { recursive: true });
    const temp = `${this.#file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(entries, null, 2));
    await rename(temp, this.#file);
  }

  #load(): Promise<Record<string, Entry>> {
    this.#entries ??= readFile(this.#file, "utf8").then(
      (raw) => {
        const value: unknown = JSON.parse(raw);
        return typeof value === "object" && value !== null && !Array.isArray(value)
          ? (value as Record<string, Entry>)
          : {};
      },
      // 文件还没有，或者坏了：从空的开始，不影响使用。
      () => ({}),
    );
    return this.#entries;
  }
}
