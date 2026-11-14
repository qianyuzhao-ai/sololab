/**
 * 笔记的数据形状。主进程的笔记中心和界面都用这一份。
 *
 * 笔记库是磁盘上的一个文件夹：文件夹就是分类，一篇笔记是一个 `标题.note.json` 文件。
 * 笔记的「路径」是相对笔记库的位置，用 / 分隔，不带后缀，比如 `00-Inbox/周会记录`。
 */

/** BlockNote 的一个块。内容原样存，笔记中心不关心里面是什么。 */
export type NoteBlock = {
  id?: string;
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: NoteBlock[];
};

export type Note = {
  /** 不随改名、移动变化，以后同步和引用都靠它。 */
  id: string;
  /** 就是文件名（不带后缀）。 */
  title: string;
  path: string;
  createdAt: string;
  updatedAt: string;
  blocks: NoteBlock[];
};

export type NoteTreeNode =
  | { kind: "folder"; name: string; path: string; children: NoteTreeNode[] }
  | { kind: "note"; title: string; path: string };

/**
 * 对一篇笔记正文的一处修改，只动最外层的块。agent 改笔记就是一串这个：
 * 文件里照着改一遍；这篇笔记正开着的话，界面在编辑器里也照着改一遍，人没保存的内容不会被盖掉。
 */
export type NoteOp =
  /** 在某个块后面插入；afterId 是 null 就放在最后。 */
  | { type: "insert"; afterId: string | null; blocks: NoteBlock[] }
  | { type: "replace"; id: string; blocks: NoteBlock[] }
  | { type: "remove"; id: string };

/**
 * 笔记库有变化时发给界面。
 * - tree：结构变了（增删、改名、移动）。是某一篇笔记或某个文件夹换了位置的话，moved 里是从哪到哪。
 * - note：某一篇的内容变了。
 *   - ops 有值：agent 改的，界面在编辑器里照着改。
 *   - external 是 true：在 SoloLab 外面改的（Finder、网盘同步、别的编辑器），界面重新读一遍。
 *   - 都没有：界面自己保存的，不用管。
 */
export type NotesEvent =
  | { kind: "tree"; moved?: { from: string; to: string; folder: boolean } }
  | { kind: "note"; path: string; ops?: NoteOp[]; external?: boolean };

export type NotesErrorCode = "not-found" | "exists" | "invalid-name" | "corrupt" | "too-large";

/** 搜索的一条结果。snippet 是命中处前后的一小段正文；只有标题命中时是正文开头。 */
export type NoteSearchHit = { path: string; title: string; snippet: string };

/**
 * 图片等附件在笔记正文里怎么记：`asset:文件名`，文件在笔记库的 `_assets/笔记id/` 里。
 * 不记完整路径，笔记改名、移动、整个笔记库搬家以后都还对得上。
 */
export const ASSET_PREFIX = "asset:";
