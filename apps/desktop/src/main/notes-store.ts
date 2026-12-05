/**
 * 笔记中心：页面套页面，数据存在 App 数据目录的一个 SQLite 数据库里。
 * 界面和 agent（MCP）都从这里读写，一律按页面的 id 找。
 *
 * - 用 Node 内置的 `node:sqlite`，不装新依赖。它是同步的：一次调用做完才返回，不会两个操作互相踩，
 *   所以不用排队。一页的正文也就几十 KB，同步读写感觉不到卡。
 * - 附件（图片等）不放进数据库，放在旁边的 `assets/页面id/` 里。
 * - 删除是放进废纸篓：只记一个删除时间，能恢复。彻底删除才真的删。
 * - 这个文件不引 Electron，测试里能直接用。
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  NoteBlock,
  NoteOp,
  NotesErrorCode,
  Page,
  PageBacklink,
  PageSearchHit,
  PagesEvent,
  PageTreeNode,
  TrashedPage,
} from "../shared/notes.ts";
import { isPageIcon } from "../shared/page-icon.ts";
import { linkedIds, plainText, usedAssets } from "./notes-blocks.ts";

/** 单个附件的上限。再大的（长视频）不适合放进来，也不适合整个读进内存。 */
const MAX_ASSET_BYTES = 100 * 1024 * 1024;
/** 没人引用的附件，放了这么久才清。刚贴进来的图，正文可能还没来得及保存。 */
const ASSET_GRACE_MS = 10 * 60 * 1000;
/** 搜索结果里，命中处前后各带多少个字。 */
const SNIPPET_RADIUS = 40;
/** 进废纸篓多久以后自动清掉。 */
const TRASH_DAYS = 30;

export class NotesError extends Error {
  readonly code: NotesErrorCode;
  constructor(code: NotesErrorCode, message: string) {
    super(message);
    this.name = "NotesError";
    this.code = code;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES pages(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  icon TEXT,
  blocks TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  trash_root INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pages_parent ON pages(parent_id, position);
CREATE TABLE IF NOT EXISTS links (
  source TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  PRIMARY KEY (source, target)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS links_target ON links(target);
`;

type Row = {
  id: string;
  parent_id: string | null;
  title: string;
  icon: string | null;
  blocks: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

/** 附件的文件名：能当文件名用，不是隐藏文件。 */
function checkFileName(raw: string): string {
  const name = raw.trim();
  if (name === "" || name.length > 200 || name.startsWith(".") || /[/\\\0]/.test(name)) {
    throw new NotesError("invalid-name", `这个名字不能用：${raw}`);
  }
  return name;
}

export class NotesStore {
  readonly #dir: string;
  readonly #db: DatabaseSync;
  readonly #now: () => Date;
  readonly #listeners = new Set<(event: PagesEvent) => void>();

  /** dir 是放数据库和附件的文件夹，不存在会建。now 只在测试里传，用来控制时间。 */
  constructor(dir: string, options: { now?: () => Date } = {}) {
    this.#dir = dir;
    this.#now = options.now ?? (() => new Date());
    mkdirSync(dir, { recursive: true });
    this.#db = new DatabaseSync(join(dir, "notes.db"));
    // WAL：写的时候先记到旁边的日志文件里，断电不会把数据库写坏。外键默认是关的，要自己打开。
    this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.#db.exec(SCHEMA);
    const columns = this.#db.prepare("PRAGMA table_info(pages)").all();
    if (!columns.some((column) => column.name === "icon")) {
      this.#db.exec("ALTER TABLE pages ADD COLUMN icon TEXT");
    }
  }

  close(): void {
    this.#db.close();
  }

  /** 订阅页面的变化，返回取消订阅的函数。 */
  subscribe(listener: (event: PagesEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 所有没删的页面，按层级和手动排的顺序。 */
  tree(): PageTreeNode[] {
    const rows = this.#db
      .prepare(
        "SELECT id, parent_id, title, icon, updated_at FROM pages WHERE deleted_at IS NULL ORDER BY position, created_at",
      )
      .all() as {
      id: string;
      parent_id: string | null;
      title: string;
      icon: string | null;
      updated_at: string;
    }[];
    const nodes = new Map<string, PageTreeNode>();
    for (const row of rows)
      nodes.set(row.id, {
        id: row.id,
        title: row.title,
        icon: row.icon,
        updatedAt: row.updated_at,
        children: [],
      });
    const roots: PageTreeNode[] = [];
    for (const row of rows) {
      const node = nodes.get(row.id);
      if (!node) continue;
      const parent = row.parent_id === null ? undefined : nodes.get(row.parent_id);
      (parent ? parent.children : roots).push(node);
    }
    return roots;
  }

  /** 读一页。在废纸篓里的读不到。 */
  read(id: string): Page {
    return this.#toPage(this.#live(id));
  }

  /** 新建一页，放在那一层的最后。parentId 不给就建在最外层。 */
  create(input: { parentId?: string | null; title?: string; blocks?: NoteBlock[] } = {}): Page {
    const parentId = input.parentId ?? null;
    if (parentId !== null) this.#live(parentId);
    const id = randomUUID();
    const now = this.#now().toISOString();
    const blocks = input.blocks ?? [];
    this.#tx(() => {
      this.#db
        .prepare(
          `INSERT INTO pages (id, parent_id, position, title, blocks, text, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          parentId,
          this.#siblings(parentId).length,
          input.title ?? "",
          JSON.stringify(blocks),
          plainText(blocks),
          now,
          now,
        );
      this.#setLinks(id, blocks);
    });
    this.#emit({ kind: "tree" });
    return this.read(id);
  }

  /** 保存正文。 */
  save(id: string, blocks: NoteBlock[]): Page {
    this.#live(id);
    this.#write(id, blocks);
    this.#emit({ kind: "page", id });
    return this.read(id);
  }

  /**
   * 读出最新的正文，改完存回去。agent 的修改走这个。
   * change 返回改完的正文，和这次具体改了哪几处（发给界面，让开着的编辑器照着改）。
   */
  edit(id: string, change: (blocks: NoteBlock[]) => { blocks: NoteBlock[]; ops: NoteOp[] }): Page {
    const { blocks, ops } = change(this.read(id).blocks);
    this.#write(id, blocks);
    this.#emit({ kind: "page", id, ops });
    return this.read(id);
  }

  /** 改标题。什么字都行，空的也行。 */
  rename(id: string, title: string): Page {
    this.#live(id);
    this.#db
      .prepare("UPDATE pages SET title = ?, updated_at = ? WHERE id = ?")
      .run(title, this.#now().toISOString(), id);
    this.#emit({ kind: "tree" });
    return this.read(id);
  }

  setIcon(id: string, icon: unknown): Page {
    if (!isPageIcon(icon)) throw new NotesError("invalid-name", "请选择一个 Emoji 作为页面图标");
    this.#live(id);
    this.#db
      .prepare("UPDATE pages SET icon = ?, updated_at = ? WHERE id = ?")
      .run(icon, this.#now().toISOString(), id);
    this.#emit({ kind: "tree" });
    return this.read(id);
  }

  /**
   * 挪到另一页下面（parentId 是 null 就是最外层），排在那一层的第 index 个；不给 index 就排最后。
   * 在同一层里换位置也用这个。不能挪进自己或者自己下面。
   */
  move(id: string, parentId: string | null, index?: number): void {
    const page = this.#live(id);
    if (parentId !== null) {
      this.#live(parentId);
      if (this.#subtree(id).includes(parentId)) {
        throw new NotesError("invalid-name", "不能把页面挪到它自己下面");
      }
    }
    this.#tx(() => {
      const siblings = this.#siblings(parentId).filter((sibling) => sibling !== id);
      const at = Math.max(0, Math.min(index ?? siblings.length, siblings.length));
      siblings.splice(at, 0, id);
      this.#db.prepare("UPDATE pages SET parent_id = ? WHERE id = ?").run(parentId, id);
      this.#renumber(siblings);
      if (page.parent_id !== parentId) this.#renumber(this.#siblings(page.parent_id));
    });
    this.#emit({ kind: "tree" });
  }

  /** 放进废纸篓，连它下面的页面一起。 */
  remove(id: string): void {
    const page = this.#live(id);
    const now = this.#now().toISOString();
    this.#tx(() => {
      const mark = this.#db.prepare(
        "UPDATE pages SET deleted_at = ?, trash_root = ? WHERE id = ? AND deleted_at IS NULL",
      );
      for (const each of this.#subtree(id)) mark.run(now, each === id ? 1 : 0, each);
      this.#renumber(this.#siblings(page.parent_id));
    });
    this.#emit({ kind: "tree" });
  }

  /** 废纸篓里有什么，刚删的在前面。 */
  trash(): TrashedPage[] {
    const rows = this.#db
      .prepare(
        "SELECT id, title, icon, deleted_at FROM pages WHERE trash_root = 1 ORDER BY deleted_at DESC",
      )
      .all() as { id: string; title: string; icon: string | null; deleted_at: string }[];
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      icon: row.icon,
      deletedAt: row.deleted_at,
    }));
  }

  /**
   * 从废纸篓里放回来，连跟着它一起删的子页面。更早单独删掉的子页面不跟着回来。
   * 放回原来的上级页面下面，排在最后；上级页面也不在了，就放到最外层。
   */
  restore(id: string): Page {
    const page = this.#trashed(id);
    this.#tx(() => {
      const parentAlive =
        page.parent_id !== null &&
        this.#db
          .prepare("SELECT 1 FROM pages WHERE id = ? AND deleted_at IS NULL")
          .get(page.parent_id) !== undefined;
      const parentId = parentAlive ? page.parent_id : null;
      const revive = this.#db.prepare(
        "UPDATE pages SET deleted_at = NULL, trash_root = 0 WHERE id = ?",
      );
      const walk = (current: string) => {
        revive.run(current);
        const children = this.#db
          .prepare("SELECT id FROM pages WHERE parent_id = ? AND deleted_at = ? AND trash_root = 0")
          .all(current, page.deleted_at) as { id: string }[];
        for (const child of children) walk(child.id);
      };
      walk(id);
      this.#db
        .prepare("UPDATE pages SET parent_id = ?, position = ? WHERE id = ?")
        .run(parentId, this.#siblings(parentId).length, id);
      this.#renumber(this.#siblings(parentId));
    });
    this.#emit({ kind: "tree" });
    return this.read(id);
  }

  /** 把废纸篓里的一页彻底删掉，连它下面所有的页面和附件。回不来。 */
  async purge(id: string): Promise<void> {
    this.#trashed(id);
    const ids = this.#subtree(id);
    // 下面的页面靠外键跟着一起删，它们各自的链接记录也是。
    this.#db.prepare("DELETE FROM pages WHERE id = ?").run(id);
    for (const each of ids) await rm(this.#assetsDir(each), { recursive: true, force: true });
  }

  /** 把进废纸篓太久的彻底删掉，返回删了几条。App 启动时调一次。 */
  async purgeExpired(days = TRASH_DAYS): Promise<number> {
    const before = new Date(this.#now().getTime() - days * 24 * 60 * 60 * 1000).toISOString();
    const expired = this.trash().filter((page) => page.deletedAt < before);
    for (const page of expired) await this.purge(page.id);
    return expired.length;
  }

  /** 按标题和正文搜。空格隔开的几个词要都出现才算，不分大小写。标题里出现的排前面。 */
  search(query: string, limit = 50): PageSearchHit[] {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const rows = this.#db
      .prepare(
        "SELECT id, title, icon, text FROM pages WHERE deleted_at IS NULL ORDER BY updated_at DESC",
      )
      .all() as { id: string; title: string; icon: string | null; text: string }[];
    const inTitle: PageSearchHit[] = [];
    const inBody: PageSearchHit[] = [];
    for (const { id, title, icon, text } of rows) {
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
      const hit = { id, title, icon, snippet };
      if (terms.every((term) => lowerTitle.includes(term))) inTitle.push(hit);
      else inBody.push(hit);
    }
    return [...inTitle, ...inBody].slice(0, limit);
  }

  /** 哪些页面链到了这一页。自己链自己的、在废纸篓里的不算。最近改过的在前面。 */
  backlinks(id: string): PageBacklink[] {
    return this.#db
      .prepare(
        `SELECT pages.id, pages.title, pages.icon FROM links JOIN pages ON pages.id = links.source
         WHERE links.target = ? AND links.source != ? AND pages.deleted_at IS NULL
         ORDER BY pages.updated_at DESC`,
      )
      .all(id, id) as PageBacklink[];
  }

  /**
   * 把一个附件（图片等）存到这一页的附件文件夹里，返回实际用的文件名。
   * 重名的自动加序号，不覆盖已有的。正文里记成 `asset:文件名`。
   */
  async saveAsset(id: string, fileName: string, bytes: Uint8Array): Promise<string> {
    if (bytes.byteLength > MAX_ASSET_BYTES) {
      throw new NotesError("too-large", "文件太大了，单个附件最多 100 MB");
    }
    this.#live(id);
    const dir = this.#assetsDir(id);
    const wanted = checkFileName(fileName);
    const extension = extname(wanted);
    const stem = wanted.slice(0, wanted.length - extension.length);
    await mkdir(dir, { recursive: true });
    const taken = new Set(await readdir(dir));
    let name = wanted;
    for (let n = 2; taken.has(name); n++) name = `${stem} ${n}${extension}`;
    // wx：已经有同名文件就失败，不覆盖。两张图同时贴进来时兜个底。
    await writeFile(join(dir, name), bytes, { flag: "wx" });
    return name;
  }

  async readAsset(id: string, fileName: string): Promise<Buffer> {
    return readFile(join(this.#assetsDir(id), checkFileName(fileName))).catch(() => {
      throw new NotesError("not-found", `找不到附件：${fileName}`);
    });
  }

  /**
   * 清掉这一页里已经没人引用的附件（图片块删了，文件还留着的那种）。返回清了几个。
   * 只清放了一阵子的：刚贴进来的图，正文可能还没保存，这时候看起来也是「没人引用」。
   * 在打开页面时调。编辑的时候不清，不然删掉图片再撤销，图就回不来了。
   */
  async cleanAssets(id: string, graceMs = ASSET_GRACE_MS): Promise<number> {
    const used = usedAssets(this.read(id).blocks);
    const dir = this.#assetsDir(id);
    const names = await readdir(dir).catch(() => [] as string[]);
    let cleaned = 0;
    for (const name of names) {
      if (used.has(name) || name.startsWith(".")) continue;
      const target = join(dir, name);
      const info = await stat(target).catch(() => undefined);
      if (!info || (graceMs > 0 && this.#now().getTime() - info.mtimeMs < graceMs)) continue;
      await rm(target, { force: true });
      cleaned += 1;
    }
    // 清空了就把空文件夹也去掉。里面还有东西时 rmdir 会失败，不用管。
    if (cleaned) await rmdir(dir).catch(() => {});
    return cleaned;
  }

  #write(id: string, blocks: NoteBlock[]): void {
    this.#tx(() => {
      this.#db
        .prepare("UPDATE pages SET blocks = ?, text = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(blocks), plainText(blocks), this.#now().toISOString(), id);
      this.#setLinks(id, blocks);
    });
  }

  #setLinks(id: string, blocks: NoteBlock[]): void {
    this.#db.prepare("DELETE FROM links WHERE source = ?").run(id);
    const insert = this.#db.prepare("INSERT INTO links (source, target) VALUES (?, ?)");
    for (const target of linkedIds(blocks)) insert.run(id, target);
  }

  /** 这一层没删的页面的 id，按顺序。 */
  #siblings(parentId: string | null): string[] {
    const rows = this.#db
      .prepare(
        "SELECT id FROM pages WHERE parent_id IS ? AND deleted_at IS NULL ORDER BY position, created_at",
      )
      .all(parentId) as { id: string }[];
    return rows.map((row) => row.id);
  }

  #renumber(ids: string[]): void {
    const update = this.#db.prepare("UPDATE pages SET position = ? WHERE id = ?");
    ids.forEach((id, index) => {
      update.run(index, id);
    });
  }

  /** 这一页和它下面所有的页面（不管删没删）的 id，自己排第一个。 */
  #subtree(id: string): string[] {
    const rows = this.#db
      .prepare(
        `WITH RECURSIVE sub(id) AS (
           SELECT ? UNION ALL SELECT pages.id FROM pages JOIN sub ON pages.parent_id = sub.id
         ) SELECT id FROM sub`,
      )
      .all(id) as { id: string }[];
    return rows.map((row) => row.id);
  }

  #row(id: string): Row | undefined {
    return this.#db
      .prepare(
        "SELECT id, parent_id, title, icon, blocks, created_at, updated_at, deleted_at FROM pages WHERE id = ?",
      )
      .get(id) as Row | undefined;
  }

  #live(id: string): Row {
    const row = this.#row(id);
    if (!row || row.deleted_at !== null) throw new NotesError("not-found", `找不到页面：${id}`);
    return row;
  }

  #trashed(id: string): Row & { deleted_at: string } {
    const row = this.#row(id);
    if (!row || row.deleted_at === null) {
      throw new NotesError("not-found", `废纸篓里没有这个页面：${id}`);
    }
    return row as Row & { deleted_at: string };
  }

  #toPage(row: Row): Page {
    let blocks: NoteBlock[];
    try {
      blocks = JSON.parse(row.blocks);
    } catch {
      throw new NotesError("corrupt", `页面的正文读不出来：${row.id}`);
    }
    return {
      id: row.id,
      parentId: row.parent_id,
      title: row.title,
      icon: row.icon,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      blocks,
    };
  }

  /** 页面的 id 是我们自己生成的，这里再查一遍，免得拼出一个跳到别处的路径。 */
  #assetsDir(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new NotesError("corrupt", "页面的 id 不对");
    return join(this.#dir, "assets", id);
  }

  /** 几句改动要么都做，要么都不做。 */
  #tx(run: () => void): void {
    this.#db.exec("BEGIN");
    try {
      run();
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  #emit(event: PagesEvent) {
    for (const listener of this.#listeners) listener(event);
  }
}
