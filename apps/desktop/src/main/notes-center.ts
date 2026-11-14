/**
 * 笔记中心：笔记库文件夹的存取都从这里走，界面和以后的 agent（MCP）都不直接碰文件。
 *
 * - 一篇笔记一个 `标题.note.json`，图片等附件以后放旁边的 `标题.assets/`，改名、移动、删除时一起带走。
 * - 写文件先写临时文件再改名，写到一半断电也不会留下半个文件。
 * - 所有改动排队，一次只做一个，不会两个操作互相踩。
 * - 这个文件不引 Electron，测试里能直接用。删除默认是真删，主进程接进来时换成「移到废纸篓」。
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type {
  Note,
  NoteBlock,
  NoteOp,
  NotesErrorCode,
  NotesEvent,
  NoteTreeNode,
} from "../shared/notes.ts";

const NOTE_SUFFIX = ".note.json";
const ASSETS_SUFFIX = ".assets";
const FILE_VERSION = 1;

export class NotesError extends Error {
  readonly code: NotesErrorCode;
  constructor(code: NotesErrorCode, message: string) {
    super(message);
    this.name = "NotesError";
    this.code = code;
  }
}

/** 存在磁盘上的样子。标题和路径不存，以文件名和位置为准。 */
type NoteFile = {
  version: number;
  id: string;
  createdAt: string;
  updatedAt: string;
  blocks: NoteBlock[];
};

const collator = new Intl.Collator("zh-Hans", { numeric: true });

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

/** 文件夹名和笔记标题的规矩：能当文件名用，不会跟我们自己的后缀、隐藏文件撞上。 */
function checkName(raw: string): string {
  const name = raw.trim();
  const bad =
    name === "" ||
    name.length > 200 ||
    name.startsWith(".") ||
    /[/\\\0]/.test(name) ||
    name.endsWith(NOTE_SUFFIX) ||
    name.endsWith(ASSETS_SUFFIX);
  if (bad) throw new NotesError("invalid-name", `这个名字不能用：${raw}`);
  return name;
}

function splitPath(path: string): string[] {
  return path === "" ? [] : path.split("/").map(checkName);
}

export class NotesCenter {
  readonly #root: string;
  readonly #trash: (path: string) => Promise<void>;
  readonly #listeners = new Set<(event: NotesEvent) => void>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(root: string, options: { trash?: (path: string) => Promise<void> } = {}) {
    this.#root = root;
    this.#trash = options.trash ?? ((path) => rm(path, { recursive: true, force: true }));
  }

  /** 订阅笔记库的变化，返回取消订阅的函数。 */
  subscribe(listener: (event: NotesEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 整个笔记库的树：文件夹在前，按名字排。隐藏文件、附件文件夹、不是笔记的文件都不出现。 */
  async tree(): Promise<NoteTreeNode[]> {
    await mkdir(this.#root, { recursive: true });
    return this.#list("");
  }

  async read(path: string): Promise<Note> {
    const file = await this.#readFile(path);
    return this.#toNote(path, file);
  }

  /** 新建笔记。同一个文件夹里标题重了，自动在后面加序号。 */
  create(input: { folder?: string; title?: string; blocks?: NoteBlock[] } = {}): Promise<Note> {
    return this.#enqueue(async () => {
      const folder = splitPath(input.folder ?? "");
      const wanted = checkName(input.title ?? "未命名");
      const dir = join(this.#root, ...folder);
      await mkdir(dir, { recursive: true });
      let title = wanted;
      for (let n = 2; await exists(join(dir, title + NOTE_SUFFIX)); n++) title = `${wanted} ${n}`;

      const now = new Date().toISOString();
      const file: NoteFile = {
        version: FILE_VERSION,
        id: randomUUID(),
        createdAt: now,
        updatedAt: now,
        blocks: input.blocks ?? [],
      };
      await this.#writeFile(join(dir, title + NOTE_SUFFIX), file);
      this.#emit({ kind: "tree" });
      return this.#toNote([...folder, title].join("/"), file);
    });
  }

  /** 保存正文。id 和创建时间不变，修改时间更新。 */
  save(path: string, blocks: NoteBlock[]): Promise<Note> {
    return this.#enqueue(async () => {
      const previous = await this.#readFile(path);
      const file: NoteFile = { ...previous, updatedAt: new Date().toISOString(), blocks };
      await this.#writeFile(this.#abs(path) + NOTE_SUFFIX, file);
      this.#emit({ kind: "note", path });
      return this.#toNote(path, file);
    });
  }

  /**
   * 读出最新的正文，改完存回去，中间不会被别的保存插进来。agent 的修改走这个。
   * change 返回改完的正文，和这次具体改了哪几处（发给界面，让开着的编辑器照着改）。
   */
  edit(
    path: string,
    change: (blocks: NoteBlock[]) => { blocks: NoteBlock[]; ops: NoteOp[] },
  ): Promise<Note> {
    return this.#enqueue(async () => {
      const previous = await this.#readFile(path);
      const { blocks, ops } = change(previous.blocks);
      const file: NoteFile = { ...previous, updatedAt: new Date().toISOString(), blocks };
      await this.#writeFile(this.#abs(path) + NOTE_SUFFIX, file);
      this.#emit({ kind: "note", path, ops });
      return this.#toNote(path, file);
    });
  }

  /** 改标题，返回新路径。 */
  async rename(path: string, title: string): Promise<string> {
    return this.#relocate(path, [...splitPath(path).slice(0, -1), checkName(title)], true);
  }

  /** 挪到另一个文件夹（不存在就建），返回新路径。 */
  async move(path: string, folder: string): Promise<string> {
    const segments = splitPath(path);
    return this.#relocate(path, [...splitPath(folder), segments[segments.length - 1] ?? ""], true);
  }

  remove(path: string): Promise<void> {
    return this.#enqueue(async () => {
      const base = this.#abs(path);
      if (!(await exists(base + NOTE_SUFFIX)))
        throw new NotesError("not-found", `找不到笔记：${path}`);
      await this.#trash(base + NOTE_SUFFIX);
      if (await exists(base + ASSETS_SUFFIX)) await this.#trash(base + ASSETS_SUFFIX);
      this.#emit({ kind: "tree" });
    });
  }

  createFolder(path: string): Promise<void> {
    return this.#enqueue(async () => {
      const dir = this.#abs(path);
      if (path === "" || (await exists(dir)))
        throw new NotesError("exists", `已经有这个文件夹：${path}`);
      await mkdir(dir, { recursive: true });
      this.#emit({ kind: "tree" });
    });
  }

  /** 文件夹改名，返回新路径。 */
  async renameFolder(path: string, name: string): Promise<string> {
    return this.#relocate(path, [...splitPath(path).slice(0, -1), checkName(name)], false);
  }

  /** 把文件夹整个挪到另一个文件夹下面，返回新路径。 */
  async moveFolder(path: string, folder: string): Promise<string> {
    const segments = splitPath(path);
    const target = splitPath(folder);
    if (target.join("/") === path || target.join("/").startsWith(`${path}/`)) {
      throw new NotesError("invalid-name", "不能把文件夹挪到它自己里面");
    }
    return this.#relocate(path, [...target, segments[segments.length - 1] ?? ""], false);
  }

  /** 删掉文件夹和里面所有的东西。 */
  removeFolder(path: string): Promise<void> {
    return this.#enqueue(async () => {
      const dir = this.#abs(path);
      if (path === "" || !(await exists(dir)))
        throw new NotesError("not-found", `找不到文件夹：${path}`);
      await this.#trash(dir);
      this.#emit({ kind: "tree" });
    });
  }

  /** 改名和移动是同一件事：换个位置。笔记要连附件文件夹一起挪。 */
  #relocate(from: string, toSegments: string[], isNote: boolean): Promise<string> {
    return this.#enqueue(async () => {
      const to = toSegments.join("/");
      if (from === "" || to === "") throw new NotesError("invalid-name", "位置不能是空的");
      const suffixes = isNote ? [NOTE_SUFFIX, ASSETS_SUFFIX] : [""];
      const source = this.#abs(from);
      const target = join(this.#root, ...toSegments);
      if (!(await exists(source + suffixes[0])))
        throw new NotesError("not-found", `找不到：${from}`);
      if (to === from) return to;
      // Mac 的磁盘默认不分大小写：只改大小写时，目标「已存在」其实就是它自己。
      const caseOnly = to.toLowerCase() === from.toLowerCase();
      if (!caseOnly && (await exists(target + suffixes[0]))) {
        throw new NotesError("exists", `已经有同名的：${to}`);
      }
      await mkdir(dirname(target), { recursive: true });
      for (const suffix of suffixes) {
        if (await exists(source + suffix)) await rename(source + suffix, target + suffix);
      }
      this.#emit(isNote ? { kind: "tree", moved: { from, to } } : { kind: "tree" });
      return to;
    });
  }

  async #list(path: string): Promise<NoteTreeNode[]> {
    const entries = await readdir(this.#abs(path), { withFileTypes: true });
    const folders: NoteTreeNode[] = [];
    const notes: NoteTreeNode[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const child = (name: string) => (path === "" ? name : `${path}/${name}`);
      if (entry.isDirectory()) {
        if (entry.name.endsWith(ASSETS_SUFFIX)) continue;
        const at = child(entry.name);
        folders.push({
          kind: "folder",
          name: entry.name,
          path: at,
          children: await this.#list(at),
        });
      } else if (entry.isFile() && entry.name.endsWith(NOTE_SUFFIX)) {
        const title = entry.name.slice(0, -NOTE_SUFFIX.length);
        notes.push({ kind: "note", title, path: child(title) });
      }
    }
    const name = (node: NoteTreeNode) => (node.kind === "folder" ? node.name : node.title);
    const byName = (a: NoteTreeNode, b: NoteTreeNode) => collator.compare(name(a), name(b));
    return [...folders.sort(byName), ...notes.sort(byName)];
  }

  /** 把笔记库里的相对路径换成磁盘上的位置。每一段都查过，出不了笔记库。 */
  #abs(path: string): string {
    return join(this.#root, ...splitPath(path));
  }

  async #readFile(path: string): Promise<NoteFile> {
    const raw = await readFile(this.#abs(path) + NOTE_SUFFIX, "utf8").catch(() => {
      throw new NotesError("not-found", `找不到笔记：${path}`);
    });
    let value: Partial<NoteFile> | null;
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
    if (
      !value ||
      typeof value.id !== "string" ||
      typeof value.createdAt !== "string" ||
      typeof value.updatedAt !== "string" ||
      !Array.isArray(value.blocks)
    ) {
      throw new NotesError("corrupt", `笔记文件读不出来：${path}`);
    }
    return value as NoteFile;
  }

  async #writeFile(file: string, content: NoteFile): Promise<void> {
    const temp = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
    await writeFile(temp, `${JSON.stringify(content, null, 2)}\n`);
    await rename(temp, file);
  }

  #toNote(path: string, file: NoteFile): Note {
    return {
      id: file.id,
      title: path.slice(path.lastIndexOf("/") + 1),
      path,
      createdAt: file.createdAt,
      updatedAt: file.updatedAt,
      blocks: file.blocks,
    };
  }

  #emit(event: NotesEvent) {
    for (const listener of this.#listeners) listener(event);
  }

  /** 改动排队执行。前一个失败不影响后一个。 */
  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => {});
    return run;
  }
}
