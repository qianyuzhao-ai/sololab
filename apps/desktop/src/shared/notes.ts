/**
 * 笔记的数据形状。主进程的笔记中心（notes-store.ts）和界面都用这一份。
 *
 * 笔记是一页一页的，页面里可以再放页面。数据存在 App 数据目录的数据库里，一律按页面的 id 找。
 */

/** BlockNote 的一个块。内容原样存，笔记中心不关心里面是什么。 */
export type NoteBlock = {
  id?: string;
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: NoteBlock[];
};

/**
 * 正文里指向另一页的链接：一个行内内容 `{ type: "noteLink", props: { id } }`。
 * 只记目标的 id，不记标题，所以目标改名、挪动以后链接不会断。
 */
export const NOTE_LINK_TYPE = "noteLink";

/**
 * 对一页正文的一处修改，只动最外层的块。agent 改笔记就是一串这个：
 * 数据库里照着改一遍；这一页正开着的话，界面在编辑器里也照着改一遍，人没保存的内容不会被盖掉。
 */
export type NoteOp =
  /** 在某个块后面插入；afterId 是 null 就放在最后。 */
  | { type: "insert"; afterId: string | null; blocks: NoteBlock[] }
  | { type: "replace"; id: string; blocks: NoteBlock[] }
  | { type: "remove"; id: string };

export type NotesErrorCode = "not-found" | "invalid-name" | "corrupt" | "too-large";

/**
 * 图片等附件在正文里怎么记：`asset:文件名`，文件在数据目录的 `notes/assets/页面id/` 里。
 * 不记完整路径，数据目录搬家以后也还对得上。
 */
export const ASSET_PREFIX = "asset:";

export type NoteExportFormat = "md" | "pdf" | "html" | "docx";

export type NoteExportAsset = { marker: string; name: string; bytes: Uint8Array };

export type Page = {
  id: string;
  /** 上级页面的 id。最外层是 null。 */
  parentId: string | null;
  /** 可以重名、可以是空的。空的在界面上显示成「未命名」。 */
  title: string;
  /** 没有图标时用默认文件图标。旧数据没有这个字段也视为未设置。 */
  icon?: string | null;
  createdAt: string;
  updatedAt: string;
  blocks: NoteBlock[];
};

/** 页面树的一个节点。children 按手动排的顺序。 */
export type PageTreeNode = {
  id: string;
  title: string;
  icon?: string | null;
  /** 最后更新时间（ISO 字符串）。从主进程读取的树会带上，手写的测试或示例数据可不传。 */
  updatedAt?: string;
  children: PageTreeNode[];
};

/**
 * 页面有变化时发给界面。
 * - tree：结构变了（新建、改标题、挪动、删除、恢复）。
 * - page：某一页的正文变了。ops 有值是 agent 改的，界面在编辑器里照着改；没有是界面自己保存的。
 */
export type PagesEvent = { kind: "tree" } | { kind: "page"; id: string; ops?: NoteOp[] };

/** 搜索的一条结果。snippet 是命中处前后的一小段正文；只有标题命中时是正文开头。 */
export type PageSearchHit = { id: string; title: string; icon?: string | null; snippet: string };

/** 反向链接的一条：哪一页链到了这里。 */
export type PageBacklink = { id: string; title: string; icon?: string | null };

/** 废纸篓里的一条。只列被直接删的那一页，跟着它一起删的子页面不单独列。 */
export type TrashedPage = { id: string; title: string; icon?: string | null; deletedAt: string };
