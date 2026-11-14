/**
 * Markdown 和 BlockNote 块互转。给 agent 用：它读到的、写进来的都是 Markdown。
 *
 * BlockNote 自带的转换只认基础写法。我们自己加的块（比如思维导图）在 Markdown 里
 * 统一写成带名字的代码块，这里负责两边对上：
 *
 *     ```mindmap
 *     - 中心
 *       - 分支
 *     ```
 */
import { ServerBlockNoteEditor } from "@blocknote/server-util";
import { getDocument } from "@blocknote/server-util/dom";
import type { NoteBlock } from "../shared/notes.ts";

/** 自己加的块：块的类型名（也是代码块的名字）→ 正文存在哪个属性里。加新块时在这里登记。 */
const FENCED_BLOCKS: Record<string, string> = {
  mindmap: "outline",
};

type ServerEditor = ReturnType<typeof ServerBlockNoteEditor.create>;
type ServerBlocks = Parameters<ServerEditor["blocksToMarkdownLossy"]>[0];

let editor: ServerEditor | undefined;
/** 模拟的网页环境启动要一点时间，整个进程共用一份，第一次用到才建。 */
function server(): ServerEditor {
  editor ??= ServerBlockNoteEditor.create({}, getDocument());
  return editor;
}

function mapBlocks(blocks: NoteBlock[], change: (block: NoteBlock) => NoteBlock): NoteBlock[] {
  return blocks.map((block) => {
    const next = change(block);
    return next.children?.length ? { ...next, children: mapBlocks(next.children, change) } : next;
  });
}

function plainText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: { text?: unknown }) => (typeof part?.text === "string" ? part.text : ""))
    .join("");
}

export async function markdownToBlocks(markdown: string): Promise<NoteBlock[]> {
  const blocks = (await server().tryParseMarkdownToBlocks(markdown)) as NoteBlock[];
  return mapBlocks(blocks, (block) => {
    const language = block.type === "codeBlock" ? block.props?.language : undefined;
    const prop = typeof language === "string" ? FENCED_BLOCKS[language] : undefined;
    if (typeof language !== "string" || !prop) return block;
    return {
      id: block.id,
      type: language,
      props: { [prop]: plainText(block.content) },
      children: [],
    };
  });
}

/** 有损：颜色、非列表的嵌套这些 Markdown 表示不了的会丢。只用来给 agent 看，不用来存。 */
export async function blocksToMarkdown(blocks: NoteBlock[]): Promise<string> {
  const plain = mapBlocks(blocks, (block) => {
    const prop = FENCED_BLOCKS[block.type];
    if (!prop) return block;
    const text = block.props?.[prop];
    return {
      id: block.id,
      type: "codeBlock",
      props: { language: block.type },
      content: [{ type: "text", text: typeof text === "string" ? text : "", styles: {} }],
      children: [],
    };
  });
  return server().blocksToMarkdownLossy(plain as ServerBlocks);
}
