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
 *
 * 笔记之间的链接在 Markdown 里写成 `[[…]]`。方括号里具体写什么由调用的人定（现在是 `标题|id`），
 * 这里只管两边换。为什么不写成 `[标题](note:id)`：BlockNote 的转换只留 http 这类网址，
 * 别的开头的链接会被整个丢掉（试过）。
 */
import { ServerBlockNoteEditor } from "@blocknote/server-util";
import { getDocument } from "@blocknote/server-util/dom";
import { NOTE_LINK_TYPE, type NoteBlock } from "../shared/notes.ts";
import { mt } from "./i18n/index.ts";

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

type Inline = Record<string, unknown>;

/**
 * 把一个块的正文（包括表格格子里的）里的行内内容过一遍。
 * change 返回要换成的几项；返回 undefined 就是不动，接着往里看。
 */
function mapInline(value: unknown, change: (item: Inline) => unknown[] | undefined): unknown {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      const changed = typeof item === "object" && item !== null ? change(item) : undefined;
      return changed ?? [mapInline(item, change)];
    });
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, mapInline(inner, change)]),
    );
  }
  return value;
}

const WIKI_LINK = /\[\[([^[\]\n]+)\]\]/g;
/** 转 Markdown 时先在链接的位置放一个记号，转完再换成 `[[…]]`，免得里面的字符被转义。 */
const LINK_MARK = /\uE000(\d+)\uE001/g;

/**
 * idOf：拿到 `[[…]]` 方括号里的字，返回它指的页面 id。给了它，正文里的 `[[…]]` 会变成笔记链接；
 * 返回 undefined 的原样留成文字。
 */
export async function markdownToBlocks(
  markdown: string,
  idOf?: (inner: string) => string | undefined,
): Promise<NoteBlock[]> {
  const blocks = (await server().tryParseMarkdownToBlocks(markdown)) as NoteBlock[];
  return mapBlocks(blocks, (block) => {
    const language = block.type === "codeBlock" ? block.props?.language : undefined;
    const prop = typeof language === "string" ? FENCED_BLOCKS[language] : undefined;
    if (typeof language !== "string" || !prop) return idOf ? linkWikiText(block, idOf) : block;
    return {
      id: block.id,
      type: language,
      props: { [prop]: plainText(block.content) },
      children: [],
    };
  });
}

function linkWikiText(block: NoteBlock, idOf: (inner: string) => string | undefined): NoteBlock {
  // 代码里的 [[…]] 是代码，不是链接。
  if (block.type === "codeBlock" || typeof block.content !== "object") return block;
  const content = mapInline(block.content, (item) => {
    const { text, styles } = item as { text?: unknown; styles?: { code?: unknown } };
    if (item.type !== "text" || typeof text !== "string" || styles?.code) return undefined;
    const parts: unknown[] = [];
    let from = 0;
    for (const match of text.matchAll(WIKI_LINK)) {
      const id = idOf((match[1] ?? "").trim());
      if (!id) continue;
      if (match.index > from) parts.push({ ...item, text: text.slice(from, match.index) });
      parts.push({ type: NOTE_LINK_TYPE, props: { id } });
      from = match.index + match[0].length;
    }
    if (!parts.length) return undefined;
    if (from < text.length) parts.push({ ...item, text: text.slice(from) });
    return parts;
  });
  return { ...block, content };
}

/**
 * 有损：颜色、非列表的嵌套这些 Markdown 表示不了的会丢。只用来给 agent 看，不用来存。
 * labelOf：按 id 返回要写在 `[[…]]` 方括号里的字。返回 undefined（目标不在了）的写成一句说明。
 */
export async function blocksToMarkdown(
  blocks: NoteBlock[],
  labelOf?: (id: string) => string | undefined,
): Promise<string> {
  const labels: string[] = [];
  const plain = mapBlocks(blocks, (block) => {
    const prop = FENCED_BLOCKS[block.type];
    if (!prop) {
      const normalized = block.type === "callout" ? { ...block, type: "quote" } : block;
      if (typeof normalized.content !== "object") return normalized;
      const content = mapInline(normalized.content, (item) => {
        if (item.type !== NOTE_LINK_TYPE) return undefined;
        const id = (item.props as { id?: unknown } | undefined)?.id;
        const label = typeof id === "string" ? labelOf?.(id) : undefined;
        const text =
          label === undefined ? mt("notes.deletedLink") : `\uE000${labels.push(label) - 1}\uE001`;
        return [{ type: "text", text, styles: {} }];
      });
      return { ...normalized, content };
    }
    const text = block.props?.[prop];
    return {
      id: block.id,
      type: "codeBlock",
      props: { language: block.type },
      content: [{ type: "text", text: typeof text === "string" ? text : "", styles: {} }],
      children: [],
    };
  });
  const markdown = await server().blocksToMarkdownLossy(plain as ServerBlocks);
  return markdown.replace(LINK_MARK, (_mark, index) => `[[${labels[Number(index)]}]]`);
}
