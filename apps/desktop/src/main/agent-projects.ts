/**
 * Coding 工作台本地项目目录列表（持久化在 userData/agent-projects.json）。
 *
 * ACP 协议本身负责按 cwd 列出和恢复会话，不需要本地存对话正文；
 * 这里只轻量保存用户添加过哪些项目目录，写文件用临时文件原子改名避免写坏。
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import type { AgentProject } from "../shared/agent.ts";

export class AgentProjectsStore {
  readonly #file: string;
  #entries: Promise<AgentProject[]> | undefined;
  #writes: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  async list(): Promise<AgentProject[]> {
    return [...(await this.#load())];
  }

  /** 添加一个项目目录（按绝对路径规范化并去重），返回最新列表。 */
  async add(projectPath: string): Promise<AgentProject[]> {
    const trimmed = projectPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      throw new Error("项目路径必须是绝对路径");
    }
    const normalized = resolve(trimmed);
    let result: AgentProject[] = [];
    const run = this.#writes.then(async () => {
      const entries = await this.#load();
      if (!entries.some((item) => item.path === normalized)) {
        entries.push({
          path: normalized,
          name: basename(normalized) || normalized,
          addedAt: new Date().toISOString(),
        });
        await this.#persist(entries);
      }
      result = [...entries];
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  /** 移除一个项目目录，返回最新列表。 */
  async remove(projectPath: string): Promise<AgentProject[]> {
    const normalized = resolve(projectPath.trim());
    let result: AgentProject[] = [];
    const run = this.#writes.then(async () => {
      const entries = await this.#load();
      const next = entries.filter((item) => item.path !== normalized);
      if (next.length !== entries.length) {
        entries.splice(0, entries.length, ...next);
        await this.#persist(entries);
      }
      result = [...entries];
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  async #persist(entries: AgentProject[]): Promise<void> {
    await mkdir(dirname(this.#file), { recursive: true });
    const temp = `${this.#file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(entries, null, 2));
    await rename(temp, this.#file);
  }

  #load(): Promise<AgentProject[]> {
    this.#entries ??= readFile(this.#file, "utf8").then(
      (raw) => {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const seen = new Set<string>();
        const list: AgentProject[] = [];
        for (const item of parsed) {
          if (
            typeof item !== "object" ||
            item === null ||
            typeof (item as { path?: unknown }).path !== "string"
          ) {
            continue;
          }
          const rawPath = (item as { path: string }).path.trim();
          if (!rawPath || !isAbsolute(rawPath)) continue;
          const normalized = resolve(rawPath);
          if (seen.has(normalized)) continue;
          seen.add(normalized);
          const name =
            typeof (item as { name?: unknown }).name === "string" &&
            (item as { name: string }).name.trim()
              ? (item as { name: string }).name.trim()
              : basename(normalized) || normalized;
          const addedAt =
            typeof (item as { addedAt?: unknown }).addedAt === "string"
              ? (item as { addedAt: string }).addedAt
              : new Date(0).toISOString();
          list.push({ path: normalized, name, addedAt });
        }
        return list;
      },
      () => [],
    );
    return this.#entries;
  }
}
