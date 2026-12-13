/**
 * 粘贴图片与 Coding 会话的关联索引（userData/pasted-images/session-index.json）。
 *
 * 聊天粘贴图片和内置浏览器截图默认落盘在 `userData/pasted-images/`。
 * 发送消息时把属于该目录的图片文件名记到对应会话下；删除会话时，只把不再被任何其他会话引用的
 * 图片文件从 `pasted-images/` 删盘，绝不碰用户自己选中的外部本地图片。
 */
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const INDEX_FILENAME = "session-index.json";

type StoredIndex = Record<string, string[]>;

export class SessionPastedImagesStore {
  readonly #dir: string;
  readonly #indexFile: string;
  #index: Promise<StoredIndex> | undefined;
  #writes: Promise<void> = Promise.resolve();

  constructor(dir: string) {
    this.#dir = resolve(dir);
    this.#indexFile = join(this.#dir, INDEX_FILENAME);
  }

  /** 将属于 pasted-images 目录的图片路径绑定到指定会话键（`${presetId}:${sessionId}`）。 */
  async record(sessionKey: string, filePaths: readonly string[]): Promise<void> {
    const key = sessionKey.trim();
    if (!key || filePaths.length === 0) return;

    const managedNames = filePaths
      .map((path) => this.#toManagedRelativePath(path))
      .filter((name): name is string => Boolean(name));
    if (managedNames.length === 0) return;

    const run = this.#writes.then(async () => {
      const index = await this.#load();
      const set = new Set(index[key] ?? []);
      let changed = false;
      for (const name of managedNames) {
        if (!set.has(name)) {
          set.add(name);
          changed = true;
        }
      }
      if (!changed) return;
      index[key] = [...set];
      await this.#persist(index);
    });
    this.#writes = run.catch(() => {});
    await run;
  }

  /**
   * 解除指定会话的图片引用，并物理删除不再被其他会话引用的粘贴图片。
   * 返回实际尝试删除并移除的文件数。
   */
  async release(sessionKey: string): Promise<number> {
    const key = sessionKey.trim();
    if (!key) return 0;

    let unreferenced: string[] = [];
    const run = this.#writes.then(async () => {
      const index = await this.#load();
      const owned = index[key];
      if (!owned?.length) {
        if (key in index) {
          delete index[key];
          await this.#persist(index);
        }
        return;
      }
      delete index[key];
      const stillReferenced = new Set<string>();
      for (const files of Object.values(index)) {
        for (const file of files) stillReferenced.add(file);
      }
      unreferenced = owned.filter((file) => !stillReferenced.has(file));
      await this.#persist(index);
    });
    this.#writes = run.catch(() => {});
    await run;

    let deletedFiles = 0;
    for (const relName of unreferenced) {
      const fullPath = resolve(this.#dir, relName);
      // 再次确认路径严格位于 pasted-images 目录内，防止索引被篡改后越界删除。
      if (!this.#toManagedRelativePath(fullPath)) continue;
      try {
        await unlink(fullPath);
        deletedFiles += 1;
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
          // 单个临时图删失败不阻断会话删除流程。
        }
      }
    }
    return deletedFiles;
  }

  #toManagedRelativePath(rawPath: string): string | undefined {
    const trimmed = rawPath.trim();
    if (!trimmed || !isAbsolute(trimmed)) return undefined;
    const resolved = resolve(trimmed);
    const rel = relative(this.#dir, resolved);
    if (!rel || rel === "." || rel.startsWith("..") || isAbsolute(rel)) return undefined;
    if (rel === INDEX_FILENAME || rel.startsWith(`${INDEX_FILENAME}${sep}`)) return undefined;
    return rel;
  }

  async #persist(index: StoredIndex): Promise<void> {
    await mkdir(this.#dir, { recursive: true });
    const temp = `${this.#indexFile}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(index, null, 2));
    await rename(temp, this.#indexFile);
  }

  #load(): Promise<StoredIndex> {
    this.#index ??= readFile(this.#indexFile, "utf8")
      .then((raw) => {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          return {};
        }
        const cleaned: StoredIndex = {};
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (!key.trim() || !Array.isArray(value)) continue;
          const files = value.filter(
            (item): item is string =>
              typeof item === "string" &&
              Boolean(item.trim()) &&
              item !== INDEX_FILENAME &&
              !item.startsWith("..") &&
              !isAbsolute(item),
          );
          if (files.length > 0) cleaned[key] = [...new Set(files)];
        }
        return cleaned;
      })
      .catch(() => ({}));
    return this.#index;
  }
}
