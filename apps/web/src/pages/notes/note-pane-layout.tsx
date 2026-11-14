import type { NoteTreeNode } from "@sololab/desktop/api";
import { type ReactNode, useId, useState } from "react";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import { NoteBreadcrumbs } from "./note-breadcrumbs.tsx";
import type { NoteHeading } from "./note-outline.ts";
import { NoteOutlineButton, NoteOutlineNav } from "./note-outline-nav.tsx";

export function NotePaneLayout({
  vaultName,
  path,
  tree,
  onSelect,
  headings,
  onNavigate,
  children,
}: {
  vaultName: string;
  path: string;
  tree: NoteTreeNode[];
  onSelect: (path: string) => void;
  headings: NoteHeading[];
  onNavigate: (id: string) => void;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4">
        <NoteBreadcrumbs vaultName={vaultName} path={path} tree={tree} onSelect={onSelect} />
        <NoteOutlineButton
          headings={headings}
          onNavigate={onNavigate}
          expanded={expanded}
          onExpandedChange={setExpanded}
          panelId={panelId}
        />
      </header>
      <div className="flex min-h-0 flex-1">
        <ScrollShadow className="flex-1" aria-label="笔记正文">
          {children}
        </ScrollShadow>
        {expanded && (
          <aside
            id={panelId}
            aria-label="标题目录"
            className="hidden min-h-0 w-56 shrink-0 flex-col gap-2 p-3 @[900px]:flex"
          >
            <h2 className="px-2 text-xs font-medium text-muted-foreground">目录</h2>
            <NoteOutlineNav headings={headings} onNavigate={onNavigate} />
          </aside>
        )}
      </div>
    </div>
  );
}
