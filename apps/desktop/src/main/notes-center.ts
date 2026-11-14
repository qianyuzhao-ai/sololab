/**
 * 笔记中心：笔记库文件夹的存取都从这里走，界面和以后的 agent（MCP）都不直接碰文件。
 *
 * - 一篇笔记一个 `标题.note.json`。
 * - 图片等附件都放在笔记库最外层的 `_assets/` 里，每篇笔记一个子文件夹，名字是笔记的 id。
 *   id 不随改名、移动变化，所以改名、移动笔记时附件不用动；删笔记时把它的子文件夹一起删。
 *   不放在每篇笔记旁边，是因为那样笔记库里到处都是附件文件夹，在 Finder 里看着乱。
 * - 写文件先写临时文件再改名，写到一半断电也不会留下半个文件。
 * - 所有改动排队，一次只做一个，不会两个操作互相踩。
 * - 这个文件不引 Electron，测试里能直接用。删除默认是真删，主进程接进来时换成「移到废纸篓」。
 */
import { randomUUID } from "node:crypto";
import { unwatchFile, watch as watchDirectory, watchFile } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, sep } from "node:path";
import type {
  Note,
  NoteBlock,
  NoteOp,
  NoteSearchHit,
  NotesErrorCode,
  NotesEvent,
  NoteTreeNode,
} from "../shared/notes.ts";
import { ASSET_PREFIX } from "../shared/notes.ts";

const NOTE_SUFFIX = ".note.json";
/** 放附件的文件夹，在笔记库最外层。界面的树里不显示它，也不能建同名的文件夹。 */
const ASSETS_DIR = "_assets";
const FILE_VERSION = 1;
/** 单个附件的上限。再大的（长视频）不适合塞进笔记库，也不适合整个读进内存。 */
const MAX_ASSET_BYTES = 100 * 1024 * 1024;
/** 没人引用的附件，放了这么久才清。刚贴进来的图，正文可能还没来得及保存。 */
const ASSET_GRACE_MS = 10 * 60 * 1000;
/** 文件夹里有动静以后，等这么久没新动静再处理。网盘同步、Finder 拷贝都是一串连着的改动。 */
const WATCH_SETTLE_MS = 200;
const WATCH_FILE_INTERVAL_MS = 500;
/** 搜索结果里，命中处前后各带多少个字。 */
const SNIPPET_RADIUS = 40;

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

/** 块里哪些字段是给人看的字：正文（text，简写时是 content）、图片说明、文件名、思维导图大纲。 */
const SEARCHABLE_KEYS = new Set(["text", "content", "caption", "name", "outline"]);

/** 把一篇笔记里能搜的字都拿出来：正文的文字，加上图片说明、思维导图大纲这类写在属性里的字。 */
function plainText(blocks: NoteBlock[]): string {
  const parts: string[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        if (typeof inner !== "string") walk(inner);
        else if (SEARCHABLE_KEYS.has(key)) {
          if (inner.trim()) parts.push(inner.trim());
        }
      }
    }
  };
  walk(blocks);
  return parts.join("\n");
}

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
    name.endsWith(NOTE_SUFFIX);
  if (bad) throw new NotesError("invalid-name", `这个名字不能用：${raw}`);
  return name;
}

function splitPath(path: string): string[] {
  const segments = path === "" ? [] : path.split("/").map(checkName);
  if (segments[0] === ASSETS_DIR) throw new NotesError("invalid-name", `这个名字不能用：${path}`);
  return segments;
}

export class NotesCenter {
  readonly #root: string;
  readonly #trash: (path: string) => Promise<void>;
  readonly #listeners = new Set<(event: NotesEvent) => void>();
  /** 搜索用的缓存：每篇笔记的纯文字，文件没变（修改时间一样）就不重新读。 */
  readonly #texts = new Map<string, { mtimeMs: number; text: string }>();
  /** 我们自己写过的笔记文件 → 写完时的修改时间。用来分辨一次文件变化是自己写的还是外面改的。 */
  readonly #ownWrites = new Map<string, number>();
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

  /**
   * 盯着笔记库文件夹：在 SoloLab 外面有改动（Finder 里增删改名、网盘同步下来新内容）就发通知。
   * 返回停止的函数。自己写的文件不算，靠修改时间认出来。
   */
  watch(): () => void {
    let timer: NodeJS.Timeout | undefined;
    let stopped = false;
    const touched = new Set<string>();
    const fileListeners = new Map<string, () => void>();
    const reported = new Map<string, string>();
    const touch = (path?: string) => {
      if (stopped) return;
      if (path) touched.add(path);
      clearTimeout(timer);
      timer = setTimeout(() => void settle(), WATCH_SETTLE_MS);
    };
    // 树现在长什么样。系统报「有动静」不代表树真的变了（比如只是改了某篇的内容），
    // 所以每次都重新看一遍，跟上次不一样才通知。
    let shape: string | undefined;
    const look = async () => {
      // 监听只能读取目录，不能像主动打开树那样创建目录，否则会复活已删除的笔记库。
      const tree = await this.#list("").catch(() => []);
      if (stopped) return JSON.stringify(tree);
      const paths = new Set<string>();
      const collect = (nodes: NoteTreeNode[]) => {
        for (const node of nodes) {
          if (node.kind === "folder") collect(node.children);
          else paths.add(node.path);
        }
      };
      collect(tree);
      for (const path of paths) {
        if (fileListeners.has(path)) continue;
        const listener = () => touch(path);
        fileListeners.set(path, listener);
        // Linux 的递归 fs.watch 在原子替换后可能仍盯着旧 inode；按路径检查补上内容变化。
        watchFile(
          this.#abs(path) + NOTE_SUFFIX,
          { interval: WATCH_FILE_INTERVAL_MS, persistent: false },
          listener,
        );
      }
      for (const [path, listener] of fileListeners) {
        if (paths.has(path)) continue;
        unwatchFile(this.#abs(path) + NOTE_SUFFIX, listener);
        fileListeners.delete(path);
        reported.delete(path);
      }
      return JSON.stringify(tree);
    };
    void look().then((first) => {
      shape ??= first;
    });
    const settle = async () => {
      const paths = [...touched];
      touched.clear();
      const now = await look();
      if (stopped) return;
      if (shape !== undefined && now !== shape) this.#emit({ kind: "tree" });
      shape = now;
      for (const path of paths) {
        const file = join(this.#root, ...path.split("/")) + NOTE_SUFFIX;
        const info = await stat(file).then(
          (info) => info,
          () => undefined,
        );
        if (stopped) return;
        // 文件没了的不用管（树已经通知过了）。修改时间跟我们写完时一样：是自己写的，不算。
        if (!info || this.#ownWrites.get(file) === info.mtimeMs) continue;
        const signature = `${info.ino}:${info.mtimeMs}:${info.ctimeMs}:${info.size}`;
        if (reported.get(path) === signature) continue;
        reported.set(path, signature);
        this.#emit({ kind: "note", path, external: true });
      }
    };
    let watcher: ReturnType<typeof watchDirectory> | undefined;
    try {
      watcher = watchDirectory(this.#root, { recursive: true }, (_type, filename) => {
        if (!filename) return;
        const segments = filename.split(sep);
        // 隐藏文件（包括我们写到一半的临时文件）和附件不影响界面。
        if (segments[0] === ASSETS_DIR || segments.some((segment) => segment.startsWith(".")))
          return;
        touch(
          filename.endsWith(NOTE_SUFFIX)
            ? segments.join("/").slice(0, -NOTE_SUFFIX.length)
            : undefined,
        );
      });
      watcher.on("error", () => {});
    } catch {
      // 目录无法监听时，已知笔记仍可通过按路径检查刷新内容。
    }
    return () => {
      stopped = true;
      clearTimeout(timer);
      watcher?.close();
      for (const [path, listener] of fileListeners)
        unwatchFile(this.#abs(path) + NOTE_SUFFIX, listener);
      fileListeners.clear();
    };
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

  /**
   * 把一个附件（图片等）存到 `_assets/笔记id/` 里，返回实际用的文件名。
   * 重名的自动加序号，不覆盖已有的。正文里记成 `asset:文件名`。
   */
  saveAsset(path: string, fileName: string, bytes: Uint8Array): Promise<string> {
    return this.#enqueue(async () => {
      if (bytes.byteLength > MAX_ASSET_BYTES) {
        throw new NotesError("too-large", "文件太大了，单个附件最多 100 MB");
      }
      const dir = this.#assetsDir((await this.#readFile(path)).id);
      const wanted = checkName(fileName);
      const extension = extname(wanted);
      const stem = wanted.slice(0, wanted.length - extension.length);
      await mkdir(dir, { recursive: true });
      let name = wanted;
      for (let n = 2; await exists(join(dir, name)); n++) name = `${stem} ${n}${extension}`;
      await writeFile(join(dir, name), bytes);
      return name;
    });
  }

  /**
   * 清掉这篇笔记里已经没人引用的附件（图片块删了，文件还留着的那种），移到废纸篓。返回清了几个。
   * 只清放了一阵子的：刚贴进来的图，正文可能还没保存，这时候看起来也是「没人引用」。
   * 在打开笔记时调。编辑的时候不清，不然删掉图片再撤销，图就回不来了。
   */
  cleanAssets(path: string, graceMs = ASSET_GRACE_MS): Promise<number> {
    return this.#enqueue(async () => {
      const file = await this.#readFile(path);
      const dir = this.#assetsDir(file.id);
      const names = await readdir(dir).catch(() => [] as string[]);
      if (!names.length) return 0;
      const used = new Set<string>();
      const walk = (value: unknown) => {
        if (typeof value === "string") {
          if (!value.startsWith(ASSET_PREFIX)) return;
          try {
            used.add(decodeURIComponent(value.slice(ASSET_PREFIX.length)));
          } catch {
            // 地址写坏了，当没有。
          }
        } else if (typeof value === "object" && value !== null) {
          for (const inner of Object.values(value)) walk(inner);
        }
      };
      walk(file.blocks);
      let cleaned = 0;
      for (const name of names) {
        if (used.has(name) || name.startsWith(".")) continue;
        const target = join(dir, name);
        const info = await stat(target).catch(() => undefined);
        if (!info || (graceMs > 0 && Date.now() - info.mtimeMs < graceMs)) continue;
        await this.#trash(target);
        cleaned += 1;
      }
      // 清空了就把空文件夹也去掉。里面还有东西时 rmdir 会失败，不用管。
      if (cleaned) await rmdir(dir).catch(() => {});
      return cleaned;
    });
  }

  /** 读一个附件。 */
  async readAsset(path: string, fileName: string): Promise<Buffer> {
    const dir = this.#assetsDir((await this.#readFile(path)).id);
    return readFile(join(dir, checkName(fileName))).catch(() => {
      throw new NotesError("not-found", `找不到附件：${fileName}`);
    });
  }

  /**
   * 按标题和正文搜。空格隔开的几个词要都出现才算，不分大小写。标题里出现的排前面。
   * 每次搜都看一遍文件的修改时间，变了的重新读，所以在别处（Finder、网盘）改的也搜得到。
   */
  async search(query: string, limit = 50): Promise<NoteSearchHit[]> {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const paths: string[] = [];
    const walk = (nodes: NoteTreeNode[]) => {
      for (const node of nodes) {
        if (node.kind === "folder") walk(node.children);
        else paths.push(node.path);
      }
    };
    walk(await this.tree());

    const inTitle: NoteSearchHit[] = [];
    const inBody: NoteSearchHit[] = [];
    for (const path of paths) {
      const text = await this.#text(path);
      if (text === undefined) continue;
      const title = path.slice(path.lastIndexOf("/") + 1);
      const lowerTitle = title.toLowerCase();
      const lowerText = text.toLowerCase();
      if (!terms.every((term) => lowerTitle.includes(term) || lowerText.includes(term))) continue;
      const at = Math.min(
        ...terms.map((term) => lowerText.indexOf(term)).filter((index) => index >= 0),
        Number.POSITIVE_INFINITY,
      );
      const start = Number.isFinite(at) ? Math.max(0, at - SNIPPET_RADIUS) : 0;
      const end = (Number.isFinite(at) ? at : 0) + SNIPPET_RADIUS * 2;
      const snippet =
        (start > 0 ? "…" : "") +
        text.slice(start, end).replace(/\s+/g, " ").trim() +
        (end < text.length ? "…" : "");
      const hit = { path, title, snippet };
      if (terms.every((term) => lowerTitle.includes(term))) inTitle.push(hit);
      else inBody.push(hit);
    }
    for (const cached of this.#texts.keys())
      if (!paths.includes(cached)) this.#texts.delete(cached);
    return [...inTitle, ...inBody].slice(0, limit);
  }

  /** 一篇笔记的纯文字，带缓存。文件读不出来（坏了、刚被删）就跳过，不让整次搜索失败。 */
  async #text(path: string): Promise<string | undefined> {
    try {
      const { mtimeMs } = await stat(this.#abs(path) + NOTE_SUFFIX);
      const cached = this.#texts.get(path);
      if (cached?.mtimeMs === mtimeMs) return cached.text;
      const text = plainText((await this.#readFile(path)).blocks);
      this.#texts.set(path, { mtimeMs, text });
      return text;
    } catch {
      return undefined;
    }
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
      // 先记下 id 再删，不然就找不到它的附件了。文件坏了读不出 id 的，只删笔记本身。
      const id = await this.#readFile(path).then(
        (file) => file.id,
        () => undefined,
      );
      await this.#trash(base + NOTE_SUFFIX);
      await this.#trashAssets(id);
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
      // 里面每篇笔记的附件也要一起删，先把 id 都记下来。
      const ids: (string | undefined)[] = [];
      const collect = async (nodes: NoteTreeNode[]) => {
        for (const node of nodes) {
          if (node.kind === "folder") await collect(node.children);
          else {
            ids.push(
              await this.#readFile(node.path).then(
                (file) => file.id,
                () => undefined,
              ),
            );
          }
        }
      };
      await collect(await this.#list(path));
      await this.#trash(dir);
      for (const id of ids) await this.#trashAssets(id);
      this.#emit({ kind: "tree" });
    });
  }

  /** 改名和移动是同一件事：换个位置。附件按笔记的 id 存，不用跟着动。 */
  #relocate(from: string, toSegments: string[], isNote: boolean): Promise<string> {
    return this.#enqueue(async () => {
      const to = toSegments.join("/");
      if (from === "" || to === "") throw new NotesError("invalid-name", "位置不能是空的");
      const suffix = isNote ? NOTE_SUFFIX : "";
      const source = this.#abs(from);
      const target = join(this.#root, ...toSegments);
      if (!(await exists(source + suffix))) throw new NotesError("not-found", `找不到：${from}`);
      if (to === from) return to;
      // Mac 的磁盘默认不分大小写：只改大小写时，目标「已存在」其实就是它自己。
      const caseOnly = to.toLowerCase() === from.toLowerCase();
      if (!caseOnly && (await exists(target + suffix))) {
        throw new NotesError("exists", `已经有同名的：${to}`);
      }
      await mkdir(dirname(target), { recursive: true });
      await rename(source + suffix, target + suffix);
      // 换了位置的文件还是我们自己写的那份，记到新位置上，免得被当成外面改的。
      const relocated = (file: string) =>
        isNote ? target + suffix : target + file.slice(source.length);
      for (const [file, mtimeMs] of [...this.#ownWrites]) {
        if (isNote ? file !== source + suffix : !file.startsWith(source + sep)) continue;
        this.#ownWrites.delete(file);
        this.#ownWrites.set(relocated(file), mtimeMs);
      }
      this.#emit({ kind: "tree", moved: { from, to, folder: !isNote } });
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
        if (path === "" && entry.name === ASSETS_DIR) continue;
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

  /** 一篇笔记放附件的文件夹。id 来自文件内容，先查一遍，免得被人改成能跳出笔记库的样子。 */
  #assetsDir(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new NotesError("corrupt", "笔记的 id 不对");
    return join(this.#root, ASSETS_DIR, id);
  }

  async #trashAssets(id: string | undefined): Promise<void> {
    if (!id || !/^[\w-]+$/.test(id)) return;
    const dir = this.#assetsDir(id);
    if (await exists(dir)) await this.#trash(dir);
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
    this.#ownWrites.set(file, (await stat(file)).mtimeMs);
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
