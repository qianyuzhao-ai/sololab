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

/** 笔记库有变化时发给界面：tree 是结构变了（增删、改名、移动），note 是某一篇的内容变了。 */
export type NotesEvent = { kind: "tree" } | { kind: "note"; path: string };

export type NotesErrorCode = "not-found" | "exists" | "invalid-name" | "corrupt";
