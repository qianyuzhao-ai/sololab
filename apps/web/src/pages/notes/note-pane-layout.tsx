import type { NoteExportFormat, PageBacklink } from "@sololab/desktop/api";
import { type ReactNode, useId, useState } from "react";
import { ContentWidthButton } from "../../components/content-width-button.tsx";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import { formatLocaleNumber, useT } from "../../lib/i18n/index.ts";
import type { ContentWidth } from "../../lib/preferences.ts";
import { NoteBacklinksButton } from "./note-backlinks.tsx";
import { NoteBreadcrumbs } from "./note-breadcrumbs.tsx";
import { NoteExportButton } from "./note-export-button.tsx";
import type { NoteHeading } from "./note-outline.ts";
import { NoteOutlineButton, NoteOutlineNav } from "./note-outline-nav.tsx";

export function NotePaneLayout({
  trail,
  onSelect,
  headings,
  onNavigate,
  loadBacklinks,
  onExport,
  wordCount = 0,
  contentWidth,
  onContentWidthChange,
  headerActions,
  children,
}: {
  /** 从最外层到当前页：前面是上级页面，最后一个是当前页。 */
  trail: { id: string; title: string; icon?: string | null }[];
  /** 打开另一页：点了面包屑里的上级页面，或者反向链接里的一条。 */
  onSelect: (id: string) => void;
  headings: NoteHeading[];
  onNavigate: (id: string) => void;
  /** 查哪些页面链到了这一页。给了才有反向链接按钮，要传不会变的函数。 */
  loadBacklinks?: () => Promise<PageBacklink[]>;
  onExport?: (format: NoteExportFormat) => Promise<void>;
  wordCount?: number;
  contentWidth?: ContentWidth;
  onContentWidthChange?: (width: ContentWidth) => void;
  /** 外层容器（如 Coding 右侧笔记面板）附加在顶栏最右侧的按钮。 */
  headerActions?: ReactNode;
  children: ReactNode;
}) {
  const { t, locale } = useT();
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4">
        <NoteBreadcrumbs trail={trail} onSelect={onSelect} />
        <div className="flex shrink-0 items-center gap-1">
          {contentWidth && onContentWidthChange && (
            <ContentWidthButton
              value={contentWidth}
              onChange={onContentWidthChange}
              menuLabel={t("notes.contentWidthMenu")}
              size="icon-sm"
            />
          )}
          <NoteOutlineButton
            headings={headings}
            onNavigate={onNavigate}
            expanded={expanded}
            onExpandedChange={setExpanded}
            panelId={panelId}
          />
          {loadBacklinks && <NoteBacklinksButton load={loadBacklinks} onSelect={onSelect} />}
          {onExport && <NoteExportButton onExport={onExport} />}
          {headerActions}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <ScrollShadow className="flex-1" aria-label={t("notes.bodyAria")}>
          {children}
        </ScrollShadow>
        {expanded && (
          <aside
            id={panelId}
            aria-label={t("notes.outline.asideAria")}
            className="hidden min-h-0 w-56 shrink-0 flex-col gap-2 p-3 @[900px]:flex"
          >
            <h2 className="px-2 text-xs font-medium text-muted-foreground">
              {t("notes.outline.heading")}
            </h2>
            <NoteOutlineNav headings={headings} onNavigate={onNavigate} />
          </aside>
        )}
      </div>
      <footer className="flex h-8 shrink-0 items-center justify-end border-t border-border/60 px-4 text-xs text-muted-foreground">
        <span className="tabular-nums" title={t("notes.wordCountTitle")}>
          {t("notes.wordCount", { count: formatLocaleNumber(wordCount, undefined, locale) })}
        </span>
      </footer>
    </div>
  );
}
