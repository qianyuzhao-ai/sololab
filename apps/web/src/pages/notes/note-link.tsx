import { createReactInlineContentSpec } from "@blocknote/react";
import { NOTE_LINK_TYPE, type PageTreeNode } from "@sololab/desktop/api";
import { FileText } from "lucide-react";
import { createContext, useContext } from "react";
import { useT } from "../../lib/i18n/index.ts";
import { PageIcon } from "./page-icon.tsx";
import { flattenPages } from "./page-tree.ts";

/** 能被链接的一页。trail 是它的上级页面，用「 / 」连起来；最外层的是空的。 */
export type NoteLinkTarget = { id: string; title: string; icon?: string | null; trail: string };

/** 把页面树摊平成能链接的页面。 */
export function collectNoteLinkTargets(tree: PageTreeNode[]): NoteLinkTarget[] {
  return flattenPages(tree).map(({ id, title, icon, trail }) => ({ id, title, icon, trail }));
}

/** 按输入的字挑页面：标题里有的排前面，其次是上级页面的标题里有的。不分大小写。 */
export function matchNoteLinkTargets(
  targets: NoteLinkTarget[],
  query: string,
  limit = 20,
): NoteLinkTarget[] {
  const wanted = query.trim().toLowerCase();
  const inTitle = targets.filter((target) => target.title.toLowerCase().includes(wanted));
  const inPath = targets.filter(
    (target) => !inTitle.includes(target) && target.trail.toLowerCase().includes(wanted),
  );
  return [...inTitle, ...inPath].slice(0, limit);
}

/**
 * 编辑器外面给进来的：按 id 找页面现在的标题和位置，以及点链接时打开它。
 * 没给（比如复制成 HTML 时、组件展示页里）链接只显示成「笔记链接」，点不了。
 */
export const NoteLinksContext = createContext<{
  find(id: string): NoteLinkTarget | undefined;
  open(id: string): void;
} | null>(null);

function NoteLink({ id }: { id: string }) {
  const { t } = useT();
  const links = useContext(NoteLinksContext);
  const target = links?.find(id);
  if (!links || !target) {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <FileText aria-hidden="true" className="size-[1em] shrink-0" />
        {links ? t("notes.link.deleted") : t("notes.link.fallback")}
      </span>
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: 编辑器正文里放 button 会打断文字选择和光标移动。
    <span
      role="link"
      tabIndex={-1}
      title={target.trail ? `${target.trail} / ${target.title}` : target.title}
      className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-0.5 font-medium underline decoration-muted-foreground/50 underline-offset-4 transition-colors hover:bg-accent hover:decoration-foreground/70"
      onClick={() => links.open(target.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter") links.open(target.id);
      }}
    >
      <PageIcon icon={target.icon} className="size-[1em] text-[1em]" />
      {target.title}
    </span>
  );
}

/**
 * 正文里指向另一篇笔记的链接。只存目标的 id，显示时再查现在的标题，所以改名、移动以后不会断。
 */
export const noteLink = createReactInlineContentSpec(
  { type: NOTE_LINK_TYPE, propSchema: { id: { default: "" } }, content: "none" },
  { render: ({ inlineContent }) => <NoteLink id={inlineContent.props.id} /> },
);
