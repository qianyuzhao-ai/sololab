/**
 * 笔记库是哪个文件夹。记在应用数据目录的一个小文件里，下次打开还是它。
 *
 * 笔记库由人自己选（可以放在网盘里）。选好以后这里建一个笔记中心，换文件夹就换一个新的。
 * 不引 Electron：删除怎么做（移到废纸篓）由主进程传进来。
 */
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { NotesEvent } from "../shared/notes.ts";
import { NotesCenter } from "./notes-center.ts";

export class NotesVault {
  readonly #configFile: string;
  readonly #trash: ((path: string) => Promise<void>) | undefined;
  readonly #listeners = new Set<(event: NotesEvent) => void>();
  #current: Promise<{ root: string; center: NotesCenter } | null> | undefined;
  /** 停掉对当前笔记库文件夹的监听。换笔记库时先停旧的。 */
  #stopWatching: (() => void) | undefined;

  constructor(configFile: string, options: { trash?: (path: string) => Promise<void> } = {}) {
    this.#configFile = configFile;
    this.#trash = options.trash;
  }

  /** 现在的笔记库文件夹。没选过，或者那个文件夹已经不在了，是 null。 */
  async root(): Promise<string | null> {
    return (await this.#load())?.root ?? null;
  }

  /** 把一个文件夹定为笔记库，并记下来。 */
  async open(root: string): Promise<void> {
    await mkdir(root, { recursive: true });
    await mkdir(dirname(this.#configFile), { recursive: true });
    const temp = `${this.#configFile}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify({ root }, null, 2));
    await rename(temp, this.#configFile);
    this.#current = Promise.resolve(this.#make(root));
    this.#emit({ kind: "tree" });
  }

  async center(): Promise<NotesCenter> {
    const current = await this.#load();
    if (!current) throw new Error("还没有选笔记库文件夹");
    return current.center;
  }

  /** 订阅笔记库的变化。换了笔记库也不用重新订阅。 */
  subscribe(listener: (event: NotesEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #load() {
    this.#current ??= (async () => {
      try {
        const value: unknown = JSON.parse(await readFile(this.#configFile, "utf8"));
        const root = (value as { root?: unknown } | null)?.root;
        if (typeof root !== "string" || !(await stat(root)).isDirectory()) return null;
        return this.#make(root);
      } catch {
        // 没选过，或者记的文件夹不在了（比如网盘没挂上）：当成没选，让人重新选。
        return null;
      }
    })();
    return this.#current;
  }

  #make(root: string) {
    this.#stopWatching?.();
    const center = new NotesCenter(root, { trash: this.#trash });
    center.subscribe((event) => this.#emit(event));
    this.#stopWatching = center.watch();
    return { root, center };
  }

  /** 退出前调：不再盯着笔记库文件夹。 */
  close() {
    this.#stopWatching?.();
    this.#stopWatching = undefined;
  }

  #emit(event: NotesEvent) {
    for (const listener of this.#listeners) listener(event);
  }
}
