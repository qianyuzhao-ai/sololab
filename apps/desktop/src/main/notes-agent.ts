/**
 * agent 用笔记的那几个动作：列出、读、新建、追加、按块改、按块删、改名、移动。
 *
 * agent 看到的、写进来的都是 Markdown，这里负责跟块互转。MCP 服务（notes-mcp.ts）只是把这些包成工具。
 *
 * 为什么按块改：块转成 Markdown 是有损的。让 agent 整篇读出来再整篇写回去，没动的地方也会被洗一遍。
 * 所以读的时候每个最外层的块前面带一行 `<!-- block:id -->`，改的时候按这个 id 只换那一块。
 */
import type { Note, NoteBlock, NoteOp, NoteTreeNode } from "../shared/notes.ts";
import { type NotesCenter, NotesError } from "./notes-center.ts";
import { blocksToMarkdown, markdownToBlocks } from "./notes-markdown.ts";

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

async function parse(markdown: string): Promise<NoteBlock[]> {
  if (!markdown.trim()) throw new NotesError("invalid-name", "内容是空的");
  return markdownToBlocks(markdown);
}

/** 笔记库里所有的文件夹和笔记，一行一个路径，文件夹以 / 结尾。 */
export async function listNotes(center: NotesCenter): Promise<string> {
  const lines: string[] = [];
  const walk = (nodes: NoteTreeNode[]) => {
    for (const node of nodes) {
      if (node.kind === "folder") {
        lines.push(`${node.path}/`);
        walk(node.children);
      } else lines.push(node.path);
    }
  };
  walk(await center.tree());
  return lines.length ? lines.join("\n") : "（笔记库是空的）";
}

/** 搜笔记。一条结果一行：路径，后面跟命中处的一小段。 */
export async function searchNotes(center: NotesCenter, query: string): Promise<string> {
  const hits = await center.search(query, 20);
  if (!hits.length) return "（没搜到）";
  return hits.map((hit) => (hit.snippet ? `${hit.path} — ${hit.snippet}` : hit.path)).join("\n");
}

/** 一篇笔记的 Markdown。每个最外层的块前面有一行 `<!-- block:id -->`。 */
export async function readNote(center: NotesCenter, path: string): Promise<string> {
  const note = await center.read(path);
  const parts = [`标题：${note.title}`, `路径：${note.path}`, `修改时间：${note.updatedAt}`];
  if (!note.blocks.length) parts.push("（正文是空的）");
  for (const block of note.blocks) {
    const markdown = (await blocksToMarkdown([block])).trim();
    parts.push(`<!-- block:${block.id ?? ""} -->\n${markdown}`);
  }
  return parts.join("\n\n");
}

export async function createNote(
  center: NotesCenter,
  input: { title: string; folder?: string; markdown?: string },
): Promise<Note> {
  const blocks = input.markdown?.trim() ? await parse(input.markdown) : [];
  return center.create({ title: input.title, folder: input.folder, blocks });
}

/** 加一段内容。afterBlockId 不给就加在最后。 */
export async function appendToNote(
  center: NotesCenter,
  path: string,
  markdown: string,
  afterBlockId?: string,
): Promise<Note> {
  const ops: NoteOp[] = [
    { type: "insert", afterId: afterBlockId ?? null, blocks: await parse(markdown) },
  ];
  return center.edit(path, (blocks) => ({ blocks: applyNoteOps(blocks, ops), ops }));
}

/** 把一个块换成新内容。新内容可以是好几个块。 */
export async function replaceBlock(
  center: NotesCenter,
  path: string,
  blockId: string,
  markdown: string,
): Promise<Note> {
  const ops: NoteOp[] = [{ type: "replace", id: blockId, blocks: await parse(markdown) }];
  return center.edit(path, (blocks) => ({ blocks: applyNoteOps(blocks, ops), ops }));
}

export function removeBlock(center: NotesCenter, path: string, blockId: string): Promise<Note> {
  const ops: NoteOp[] = [{ type: "remove", id: blockId }];
  return center.edit(path, (blocks) => ({ blocks: applyNoteOps(blocks, ops), ops }));
}
