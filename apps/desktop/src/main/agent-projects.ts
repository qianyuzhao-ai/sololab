/**
 * Coding 工作台本地项目目录列表（持久化在 userData/agent-projects.json）。
 *
 * 保存「用户添加的项目列表」「已置顶的项目列表」以及「手动排序的项目顺序」。
 * 不再维护任何 hidden 黑名单：移除/删除项目时直接清理该项目与会话，
 * 之后若用户重新添加或新建会话，项目自然会作为干净分组重新出现。
 * 写文件用临时文件原子改名避免写坏，向后兼容旧版数组 JSON 与带遗留 hidden 字段的对象格式。
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import type { AgentProject, AgentProjectsSnapshot } from "../shared/agent.ts";

type StoredProjects = {
  projects: AgentProject[];
  pinnedProjects: string[];
  manualOrder: string[];
};

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function normalizePath(raw: string): string {
  return resolve(safeDecode(raw.trim()));
}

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
    const normalized = normalizePath(rawPath);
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

function parsePathList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || !isAbsolute(trimmed)) continue;
    const normalized = normalizePath(trimmed);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    list.push(normalized);
  }
  return list;
}

function snapshotOf(state: StoredProjects): AgentProjectsSnapshot {
  return {
    projects: [...state.projects],
    pinnedProjects: [...state.pinnedProjects],
    manualOrder: [...state.manualOrder],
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

  /** 添加一个项目目录（按绝对路径规范化并去重），返回最新快照。 */
  async add(projectPath: string): Promise<AgentProjectsSnapshot> {
    const trimmed = projectPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      throw new Error("项目路径必须是绝对路径");
    }
    const normalized = normalizePath(trimmed);
    let result: AgentProjectsSnapshot = { projects: [], pinnedProjects: [], manualOrder: [] };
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
      if (changed) {
        await this.#persist(state);
      }
      result = snapshotOf(state);
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  /** 从侧栏项目列表中移除一个目录（同步清理其置顶与手动排序记录），不留黑名单。 */
  async remove(projectPath: string): Promise<AgentProjectsSnapshot> {
    const trimmed = projectPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      throw new Error("项目路径必须是绝对路径");
    }
    const normalized = normalizePath(trimmed);
    let result: AgentProjectsSnapshot = { projects: [], pinnedProjects: [], manualOrder: [] };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      let changed = false;
      const nextProjects = state.projects.filter((item) => item.path !== normalized);
      if (nextProjects.length !== state.projects.length) {
        state.projects.splice(0, state.projects.length, ...nextProjects);
        changed = true;
      }
      const nextPinned = state.pinnedProjects.filter((item) => item !== normalized);
      if (nextPinned.length !== state.pinnedProjects.length) {
        state.pinnedProjects.splice(0, state.pinnedProjects.length, ...nextPinned);
        changed = true;
      }
      const nextOrder = state.manualOrder.filter((item) => item !== normalized);
      if (nextOrder.length !== state.manualOrder.length) {
        state.manualOrder.splice(0, state.manualOrder.length, ...nextOrder);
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

  /** 置顶或取消置顶一个项目目录（同时兼容自动发现的项目）。 */
  async setPinned(projectPath: string, pinned: boolean): Promise<AgentProjectsSnapshot> {
    const trimmed = projectPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      throw new Error("项目路径必须是绝对路径");
    }
    const normalized = normalizePath(trimmed);
    let result: AgentProjectsSnapshot = { projects: [], pinnedProjects: [], manualOrder: [] };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      let changed = false;
      const exists = state.pinnedProjects.includes(normalized);
      if (pinned && !exists) {
        state.pinnedProjects.push(normalized);
        changed = true;
      } else if (!pinned && exists) {
        const nextPinned = state.pinnedProjects.filter((item) => item !== normalized);
        state.pinnedProjects.splice(0, state.pinnedProjects.length, ...nextPinned);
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

  /** 保存用户手动拖拽后的项目排序顺序。 */
  async setManualOrder(paths: readonly string[]): Promise<AgentProjectsSnapshot> {
    const normalizedOrder = parsePathList(paths);
    let result: AgentProjectsSnapshot = { projects: [], pinnedProjects: [], manualOrder: [] };
    const run = this.#writes.then(async () => {
      const state = await this.#load();
      const sameLength = normalizedOrder.length === state.manualOrder.length;
      const sameItems =
        sameLength && normalizedOrder.every((item, index) => item === state.manualOrder[index]);
      if (!sameItems) {
        state.manualOrder.splice(0, state.manualOrder.length, ...normalizedOrder);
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
          return {
            projects: parseProjectList(parsed),
            pinnedProjects: [],
            manualOrder: [],
          };
        }
        if (typeof parsed === "object" && parsed !== null) {
          const obj = parsed as {
            projects?: unknown;
            pinnedProjects?: unknown;
            manualOrder?: unknown;
          };
          return {
            projects: parseProjectList(obj.projects),
            pinnedProjects: parsePathList(obj.pinnedProjects),
            manualOrder: parsePathList(obj.manualOrder),
          };
        }
        return { projects: [], pinnedProjects: [], manualOrder: [] };
      },
      () => ({ projects: [], pinnedProjects: [], manualOrder: [] }),
    );
    return this.#state;
  }
}
