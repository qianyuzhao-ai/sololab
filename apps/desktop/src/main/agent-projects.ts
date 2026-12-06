/**
 * Coding 工作台本地项目目录列表（持久化在 userData/agent-projects.json）。
 *
 * 作为项目分组的唯一数据源：同时保存「用户添加的项目列表」和「用户显式从侧栏移除（隐藏）的目录」，
 * 避免自动发现历史会话 cwd 时把用户已经移除的项目重新拉回来。
 * 写文件用临时文件原子改名避免写坏，向后兼容旧版数组 JSON 格式。
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import type { AgentProject, AgentProjectsSnapshot } from "../shared/agent.ts";

type StoredProjects = {
  projects: AgentProject[];
  hidden: string[];
  hiddenAt: Record<string, string>;
};

function parseProjectList(raw: unknown): AgentProject[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: AgentProject[] = [];
  for (const item of raw) {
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
}

function parseHiddenList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || !isAbsolute(trimmed)) continue;
    const normalized = resolve(trimmed);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    list.push(normalized);
  }
  return list;
}

function parseHiddenAt(
  raw: unknown,
  hidden: readonly string[],
  fallbackIso: string,
): { hiddenAt: Record<string, string>; migrated: boolean } {
  const rawMap =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const normalizedRaw = new Map<string, string>();
  for (const [key, value] of Object.entries(rawMap)) {
    const trimmed = key.trim();
    if (!trimmed || !isAbsolute(trimmed) || typeof value !== "string") continue;
    if (!Number.isFinite(Date.parse(value))) continue;
    normalizedRaw.set(resolve(trimmed), value);
  }
  const hiddenAt: Record<string, string> = {};
  let migrated = false;
  for (const path of hidden) {
    const existing = normalizedRaw.get(path);
    if (existing) {
      hiddenAt[path] = existing;
    } else {
      // 旧版数据只存了 hidden 路径数组、没有移除时间；补记当前时间，
      // 既不会让旧历史会话突然复活，也能让之后新建的聊天自动恢复显示目录。
      hiddenAt[path] = fallbackIso;
      migrated = true;
    }
  }
  return { hiddenAt, migrated };
}

function snapshotOf(state: StoredProjects): AgentProjectsSnapshot {
  return {
    projects: [...state.projects],
    hidden: [...state.hidden],
    hiddenAt: { ...state.hiddenAt },
  };
}

export class AgentProjectsStore {
  readonly #file: string;
  #state: Promise<StoredProjects> | undefined;
  #writes: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  async list(): Promise<AgentProjectsSnapshot> {
    const state = await this.#load();
    return snapshotOf(state);
  }

  /** 添加一个项目目录（按绝对路径规范化并去重，并从隐藏列表中移除），返回最新快照。 */
  async add(projectPath: string): Promise<AgentProjectsSnapshot> {
    const trimmed = projectPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      throw new Error("项目路径必须是绝对路径");
    }
    const normalized = resolve(trimmed);
    let result: AgentProjectsSnapshot = { projects: [], hidden: [], hiddenAt: {} };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      let changed = false;
      if (!state.projects.some((item) => item.path === normalized)) {
        state.projects.unshift({
          path: normalized,
          name: basename(normalized) || normalized,
          addedAt: new Date().toISOString(),
        });
        changed = true;
      }
      const nextHidden = state.hidden.filter((item) => item !== normalized);
      if (nextHidden.length !== state.hidden.length) {
        state.hidden.splice(0, state.hidden.length, ...nextHidden);
        changed = true;
      }
      if (normalized in state.hiddenAt) {
        delete state.hiddenAt[normalized];
        changed = true;
      }
      if (changed) {
        await this.#persist(state);
      }
      result = snapshotOf(state);
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  /** 从侧栏移除一个项目目录（同时记入隐藏列表与移除时间，避免历史会话把它拉回），返回最新快照。 */
  async remove(projectPath: string): Promise<AgentProjectsSnapshot> {
    const trimmed = projectPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      throw new Error("项目路径必须是绝对路径");
    }
    const normalized = resolve(trimmed);
    let result: AgentProjectsSnapshot = { projects: [], hidden: [], hiddenAt: {} };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      const nextProjects = state.projects.filter((item) => item.path !== normalized);
      if (nextProjects.length !== state.projects.length) {
        state.projects.splice(0, state.projects.length, ...nextProjects);
      }
      if (!state.hidden.includes(normalized)) {
        state.hidden.push(normalized);
      }
      state.hiddenAt[normalized] = new Date().toISOString();
      await this.#persist(state);
      result = snapshotOf(state);
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  /** 仅解除某个目录的隐藏标记（例如该目录下刚新建了会话），返回最新快照。 */
  async unhide(projectPath: string): Promise<AgentProjectsSnapshot> {
    const trimmed = projectPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      return this.list();
    }
    const normalized = resolve(trimmed);
    let result: AgentProjectsSnapshot = { projects: [], hidden: [], hiddenAt: {} };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      let changed = false;
      const nextHidden = state.hidden.filter((item) => item !== normalized);
      if (nextHidden.length !== state.hidden.length) {
        state.hidden.splice(0, state.hidden.length, ...nextHidden);
        changed = true;
      }
      if (normalized in state.hiddenAt) {
        delete state.hiddenAt[normalized];
        changed = true;
      }
      if (changed) {
        await this.#persist(state);
      }
      result = snapshotOf(state);
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  async #persist(state: StoredProjects): Promise<void> {
    await mkdir(dirname(this.#file), { recursive: true });
    const temp = `${this.#file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2));
    await rename(temp, this.#file);
  }

  #load(): Promise<StoredProjects> {
    this.#state ??= readFile(this.#file, "utf8").then(
      (raw) => {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return { projects: parseProjectList(parsed), hidden: [], hiddenAt: {} };
        }
        if (typeof parsed === "object" && parsed !== null) {
          const obj = parsed as { projects?: unknown; hidden?: unknown; hiddenAt?: unknown };
          const projects = parseProjectList(obj.projects);
          const projectPaths = new Set(projects.map((item) => item.path));
          const hidden = parseHiddenList(obj.hidden).filter((path) => !projectPaths.has(path));
          const { hiddenAt, migrated } = parseHiddenAt(
            obj.hiddenAt,
            hidden,
            new Date().toISOString(),
          );
          const state: StoredProjects = { projects, hidden, hiddenAt };
          if (migrated) {
            this.#writes = this.#writes.then(() => this.#persist(state)).catch(() => {});
          }
          return state;
        }
        return { projects: [], hidden: [], hiddenAt: {} };
      },
      () => ({ projects: [], hidden: [], hiddenAt: {} }),
    );
    return this.#state;
  }
}
