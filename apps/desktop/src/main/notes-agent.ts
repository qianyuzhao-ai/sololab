/**
 * agent 用笔记的那几个动作：列出、搜、读、新建、追加、按块改、按块删。
 *
 * agent 看到的、写进来的都是 Markdown，这里负责跟块互转。MCP 服务（notes-mcp.ts）只是把这些包成工具。
 * 页面一律按 id 指代：标题可以重名、可以是空的，认不准是哪一页。
 *
 * 为什么按块改：块转成 Markdown 是有损的。让 agent 整篇读出来再整篇写回去，没动的地方也会被洗一遍。
 * 所以读的时候每个最外层的块前面带一行 `<!-- block:id -->`，改的时候按这个 id 只换那一块。
 */
import type { NoteBlock, NoteOp, Page, PageTreeNode } from "../shared/notes.ts";
import { blocksToMarkdown, markdownToBlocks } from "./notes-markdown.ts";
import { NotesError, type NotesStore } from "./notes-store.ts";

/** 把一串修改照着做一遍。只找最外层的块；找不到的块报错，让 agent 重新读一下再改。 */
export function applyNoteOps(blocks: NoteBlock[], ops: NoteOp[]): NoteBlock[] {
  let next = [...blocks];
  const indexOf = (id: string) => {
    const index = next.findIndex((block) => block.id === id);
    if (index < 0) {
      throw new NotesError("not-found", `找不到这个块：${id}。笔记可能已经变了，重新读一下再改。`);
    }
    return index;
  };
  for (const op of ops) {
    if (op.type === "insert") {
      const at = op.afterId === null ? next.length : indexOf(op.afterId) + 1;
      next = [...next.slice(0, at), ...op.blocks, ...next.slice(at)];
    } else if (op.type === "replace") {
      const at = indexOf(op.id);
      next = [...next.slice(0, at), ...op.blocks, ...next.slice(at + 1)];
    } else {
      const at = indexOf(op.id);
      next = [...next.slice(0, at), ...next.slice(at + 1)];
    }
  }
  return next;
}

/** 给 agent 看的标题。空标题写成「未命名」，跟界面上一样。 */
const shown = (title: string) => title.trim() || "未命名";

/** 所有页面的 id → 标题。 */
function titles(store: NotesStore): Map<string, string> {
  const byId = new Map<string, string>();
  const walk = (nodes: PageTreeNode[]) => {
    for (const node of nodes) {
      byId.set(node.id, node.title);
      walk(node.children);
    }
  };
  walk(store.tree());
  return byId;
}

/**
 * 笔记链接在 Markdown 里写成 `[[标题|id]]`。认的是 `|` 后面的 id，标题只是给人和 agent 看的；
 * 只写 `[[id]]` 也行。id 对不上已有页面的，原样留成文字。
 */
async function parse(store: NotesStore, markdown: string): Promise<NoteBlock[]> {
  if (!markdown.trim()) throw new NotesError("invalid-name", "内容是空的");
  const known = titles(store);
  return markdownToBlocks(markdown, (inner) => {
    const id = inner.slice(inner.lastIndexOf("|") + 1).trim();
    return known.has(id) ? id : undefined;
  });
}

/** 所有页面，一行一页，子页面缩进两格。每行是「- 标题 (id: …)」。 */
export function listNotes(store: NotesStore): string {
  const lines: string[] = [];
  const walk = (nodes: PageTreeNode[], depth: number) => {
    for (const node of nodes) {
      lines.push(`${"  ".repeat(depth)}- ${shown(node.title)} (id: ${node.id})`);
      walk(node.children, depth + 1);
    }
  };
  walk(store.tree(), 0);
  return lines.length ? lines.join("\n") : "（还没有页面）";
}

/** 搜笔记。一条结果一行：标题 (id: …)，后面跟命中处的一小段。 */
export function searchNotes(store: NotesStore, query: string): string {
  const hits = store.search(query, 20);
  if (!hits.length) return "（没搜到）";
  return hits
    .map((hit) => {
      const head = `${shown(hit.title)} (id: ${hit.id})`;
      return hit.snippet ? `${head} — ${hit.snippet}` : head;
    })
    .join("\n");
}

/** 一页的 Markdown。每个最外层的块前面有一行 `<!-- block:id -->`。 */
export async function readNote(store: NotesStore, id: string): Promise<string> {
  const page = store.read(id);
  const known = titles(store);
  const parent = page.parentId === null ? undefined : known.get(page.parentId);
  const parts = [
    `标题：${shown(page.title)}`,
    `id：${page.id}`,
    `上级页面：${parent === undefined ? "（最外层）" : `${shown(parent)} (id: ${page.parentId})`}`,
    `修改时间：${page.updatedAt}`,
  ];
  if (!page.blocks.length) parts.push("（正文是空的）");
  // 标题里的 [ ] | 会把链接的写法弄乱，换成空格。认的是 id，标题差一点不要紧。
  const label = (target: string) => {
    const title = known.get(target);
    return title === undefined ? undefined : `${shown(title).replace(/[[\]|]/g, " ")}|${target}`;
  };
  for (const block of page.blocks) {
    const markdown = (await blocksToMarkdown([block], label)).trim();
    parts.push(`<!-- block:${block.id ?? ""} -->\n${markdown}`);
  }
  return parts.join("\n\n");
}

/** 新建一页。parentId 不给就建在最外层。 */
export async function createNote(
  store: NotesStore,
  input: { title: string; parentId?: string; markdown?: string },
): Promise<Page> {
  const blocks = input.markdown?.trim() ? await parse(store, input.markdown) : [];
  return store.create({ title: input.title, parentId: input.parentId, blocks });
}

/** 加一段内容。afterBlockId 不给就加在最后。 */
export async function appendToNote(
  store: NotesStore,
  id: string,
  markdown: string,
  afterBlockId?: string,
): Promise<Page> {
  const ops: NoteOp[] = [
    { type: "insert", afterId: afterBlockId ?? null, blocks: await parse(store, markdown) },
  ];
  return store.edit(id, (blocks) => ({ blocks: applyNoteOps(blocks, ops), ops }));
}

/** 把一个块换成新内容。新内容可以是好几个块。 */
export async function replaceBlock(
  store: NotesStore,
  id: string,
  blockId: string,
  markdown: string,
): Promise<Page> {
  const ops: NoteOp[] = [{ type: "replace", id: blockId, blocks: await parse(store, markdown) }];
  return store.edit(id, (blocks) => ({ blocks: applyNoteOps(blocks, ops), ops }));
}

export function removeBlock(store: NotesStore, id: string, blockId: string): Page {
  const ops: NoteOp[] = [{ type: "remove", id: blockId }];
  return store.edit(id, (blocks) => ({ blocks: applyNoteOps(blocks, ops), ops }));
}

export type NoteBatchEditOp =
  | { op: "insert"; markdown: string; afterBlockId?: string }
  | { op: "replace"; blockId: string; markdown: string }
  | { op: "delete"; blockId: string };

/** 按顺序批量应用多处块级修改（可选顺手改标题），整批原子生效。 */
export async function editNoteBlocks(
  store: NotesStore,
  id: string,
  operations: readonly NoteBatchEditOp[],
  options?: { title?: string },
): Promise<Page> {
  if (operations.length === 0) {
    throw new NotesError("invalid-name", "至少提供一条修改操作");
  }
  const ops: NoteOp[] = [];
  for (const item of operations) {
    if (item.op === "insert") {
      const afterId = item.afterBlockId?.trim() || null;
      ops.push({ type: "insert", afterId, blocks: await parse(store, item.markdown) });
    } else if (item.op === "replace") {
      const blockId = item.blockId.trim();
      if (!blockId) throw new NotesError("invalid-name", "缺少要操作的块 id");
      ops.push({ type: "replace", id: blockId, blocks: await parse(store, item.markdown) });
    } else {
      const blockId = item.blockId.trim();
      if (!blockId) throw new NotesError("invalid-name", "缺少要操作的块 id");
      ops.push({ type: "remove", id: blockId });
    }
  }
  const page = store.edit(id, (blocks) => ({ blocks: applyNoteOps(blocks, ops), ops }));
  if (options?.title !== undefined) {
    return store.rename(id, options.title);
  }
  return page;
}
