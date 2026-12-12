import type { PageTreeNode } from "@sololab/desktop/api";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  FolderInput,
  Library,
  Plus,
  Search,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "../../components/ui/input-group.tsx";
import { type AppLocale, formatLocaleDate, useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";
import { RowContextMenu, RowMenuButton } from "../coding/row-actions.tsx";
import { PageIcon } from "./page-icon.tsx";
import { buildLibraryRows, collectParentIds, countPages } from "./page-tree.ts";
import { HighlightedText } from "./page-tree-row.tsx";

function formatUpdatedAt(
  iso: string | undefined,
  locale: AppLocale,
): { short: string; full: string } | undefined {
  if (!iso) return undefined;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return undefined;
  const date = new Date(ts);
  const short =
    date.getFullYear() === new Date().getFullYear()
      ? formatLocaleDate(
          date,
          { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" },
          locale,
        )
      : formatLocaleDate(date, { year: "numeric", month: "numeric", day: "numeric" }, locale);
  const full = formatLocaleDate(
    date,
    { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" },
    locale,
  );
  return { short, full };
}

function hasAnyUpdatedAt(nodes: PageTreeNode[]): boolean {
  return nodes.some((node) => Boolean(node.updatedAt) || hasAnyUpdatedAt(node.children));
}

/**
 * 笔记库页面：占着正文的位置，默认把全部页面（包含所有子页面）和父子层级关系用列表摊开显示。
 * 可以直接点开任意一页、按名字或路径筛选、折叠或展开某个分支，也可以新建、移动或移到废纸篓。
 */
export function NotesLibraryPage({
  tree,
  onSelect,
  onOpenInNewTab,
  onCreate,
  onRequestMove,
  onRemove,
  headerActions,
}: {
  tree: PageTreeNode[];
  onSelect: (id: string) => void;
  onOpenInNewTab?: (id: string) => void;
  onCreate: (parentId?: string) => void;
  onRequestMove: (id: string) => void;
  onRemove: (id: string) => void;
  /** 外层容器（如 Coding 右侧笔记面板）附加在顶栏最右侧的按钮。 */
  headerActions?: ReactNode;
}) {
  const { t, locale } = useT();
  const [query, setQuery] = useState("");
  // 默认全部展开，只记被用户手动收起来的父页面 id。
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const totalCount = useMemo(() => countPages(tree), [tree]);
  const parentIds = useMemo(() => collectParentIds(tree), [tree]);
  const showUpdatedAt = useMemo(() => hasAnyUpdatedAt(tree), [tree]);

  const terms = useMemo(() => query.trim().split(/\s+/).filter(Boolean), [query]);
  const filtering = terms.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换界面语言时刷新无标题页面的兜底文案。
  const rows = useMemo(
    () => buildLibraryRows(tree, { collapsed, query }),
    [tree, collapsed, query, locale],
  );
  const matchedCount = useMemo(
    () => (filtering ? rows.filter((row) => row.matched).length : rows.length),
    [filtering, rows],
  );
  const allCollapsed = parentIds.length > 0 && parentIds.every((id) => collapsed.has(id));

  const toggleCollapsed = (id: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const toggleAllCollapsed = () => {
    setCollapsed(allCollapsed ? new Set() : new Set(parentIds));
  };

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="text-sm font-medium">{t("notes.library.title")}</h1>
          <span className="text-xs text-muted-foreground tabular-nums">
            {t("notes.library.totalCount", { count: totalCount })}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={() => onCreate()}>
            <SquarePen aria-hidden="true" className="size-3.5" />
            {t("notes.newPage")}
          </Button>
          {headerActions && <div className="flex shrink-0 items-center gap-1">{headerActions}</div>}
        </div>
      </header>
      <ScrollShadow className="flex-1" aria-label={t("notes.library.scrollAria")}>
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-6 pt-6 pb-10">
          {tree.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Library />
                </EmptyMedia>
                <EmptyTitle>{t("notes.library.emptyTitle")}</EmptyTitle>
                <EmptyDescription>{t("notes.library.emptyDescription")}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={() => onCreate()}>
                  {t("notes.newPage")}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <InputGroup className="h-8 max-w-xs flex-1">
                  <InputGroupAddon align="inline-start">
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                  <InputGroupInput
                    aria-label={t("notes.library.filterAria")}
                    placeholder={t("notes.library.filterPlaceholder")}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && query) {
                        event.preventDefault();
                        setQuery("");
                      }
                    }}
                  />
                  {query && (
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        size="icon-xs"
                        aria-label={t("notes.library.clearFilter")}
                        onClick={() => setQuery("")}
                      >
                        <X aria-hidden="true" />
                      </InputGroupButton>
                    </InputGroupAddon>
                  )}
                </InputGroup>
                {filtering ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t("notes.library.matchedCount", { count: matchedCount })}
                  </span>
                ) : (
                  parentIds.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 text-xs text-muted-foreground"
                      onClick={toggleAllCollapsed}
                    >
                      {allCollapsed ? (
                        <>
                          <ChevronsUpDown aria-hidden="true" className="size-3.5" />
                          {t("notes.sidebar.expandAll")}
                        </>
                      ) : (
                        <>
                          <ChevronsDownUp aria-hidden="true" className="size-3.5" />
                          {t("notes.sidebar.collapseAll")}
                        </>
                      )}
                    </Button>
                  )
                )}
              </div>

              <div className="overflow-hidden rounded-lg border border-border/70 bg-background">
                <div className="flex h-9 items-center gap-3 border-b border-border/70 bg-muted/30 px-3 text-xs font-medium text-muted-foreground">
                  <div className="min-w-0 flex-1 pl-1">{t("notes.library.colPage")}</div>
                  <div className="hidden w-44 shrink-0 @[540px]:block @[760px]:w-56">
                    {t("notes.library.colParent")}
                  </div>
                  {showUpdatedAt && (
                    <div className="hidden w-28 shrink-0 text-right @[720px]:block">
                      {t("notes.library.colUpdated")}
                    </div>
                  )}
                  <div className="w-14 shrink-0" />
                </div>

                {rows.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                    <p className="text-sm text-muted-foreground">{t("notes.library.noMatches")}</p>
                    <Button variant="ghost" size="sm" onClick={() => setQuery("")}>
                      {t("notes.library.clearFilter")}
                    </Button>
                  </div>
                ) : (
                  <ul aria-label={t("notes.library.allPagesAria")}>
                    {rows.map((row) => {
                      const updated = formatUpdatedAt(row.updatedAt, locale);
                      let guideLevel = 0;
                      const actions = [
                        ...(onOpenInNewTab
                          ? [
                              {
                                key: "open-in-new-tab",
                                label: t("notes.sidebar.openInNewTab"),
                                icon: ExternalLink,
                                onSelect: () => onOpenInNewTab(row.id),
                              },
                            ]
                          : []),
                        {
                          key: "create",
                          label: t("notes.sidebar.newSubpage"),
                          icon: SquarePen,
                          separatorBefore: Boolean(onOpenInNewTab),
                          onSelect: () => onCreate(row.id),
                        },
                        {
                          key: "move",
                          label: t("notes.sidebar.moveTo"),
                          icon: FolderInput,
                          onSelect: () => onRequestMove(row.id),
                        },
                        {
                          key: "remove",
                          label: t("notes.sidebar.moveToTrash"),
                          icon: Trash2,
                          destructive: true,
                          separatorBefore: true,
                          onSelect: () => onRemove(row.id),
                        },
                      ];
                      return (
                        <RowContextMenu key={row.id} actions={actions}>
                          <li className="group/row relative flex h-10 items-center gap-3 border-b border-border/40 px-3 text-sm transition-colors last:border-b-0 hover:bg-accent/60 has-[:focus-visible]:bg-accent/60">
                            <div className="flex h-full min-w-0 flex-1 items-center">
                              {/* 每一列固定 24px，所有连接线都对齐在格子中间（12px） */}
                              <div className="flex h-full shrink-0 items-center">
                                {row.ancestorGuides.map((hasMore) => {
                                  guideLevel += 1;
                                  return (
                                    <span
                                      key={`${row.id}-guide-${guideLevel}`}
                                      aria-hidden="true"
                                      className="relative h-full w-6 shrink-0"
                                    >
                                      {hasMore && (
                                        <span className="absolute top-0 -bottom-px left-3 w-px bg-border" />
                                      )}
                                    </span>
                                  );
                                })}
                                {row.depth > 0 && (
                                  <span aria-hidden="true" className="relative h-full w-6 shrink-0">
                                    <span
                                      className={cn(
                                        "absolute left-3 w-px bg-border",
                                        row.isLast ? "top-0 h-1/2" : "top-0 -bottom-px",
                                      )}
                                    />
                                    <span className="absolute top-1/2 right-0 left-3 h-px bg-border" />
                                  </span>
                                )}
                                <span className="relative flex h-full w-6 shrink-0 items-center justify-center">
                                  {!filtering && row.hasChildren ? (
                                    <>
                                      <button
                                        type="button"
                                        aria-label={
                                          row.showingChildren
                                            ? t("notes.library.collapseChildrenAria", {
                                                title: row.title,
                                              })
                                            : t("notes.library.expandChildrenAria", {
                                                title: row.title,
                                              })
                                        }
                                        aria-expanded={row.showingChildren}
                                        className="relative z-10 flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:bg-foreground/10 focus-visible:ring-1 focus-visible:ring-ring"
                                        onClick={() => toggleCollapsed(row.id)}
                                      >
                                        <ChevronRight
                                          aria-hidden="true"
                                          className={cn(
                                            "size-3.5 transition-transform",
                                            row.showingChildren && "rotate-90",
                                          )}
                                        />
                                      </button>
                                      {row.showingChildren && (
                                        <span
                                          aria-hidden="true"
                                          className="absolute top-[calc(50%+10px)] -bottom-px left-3 w-px bg-border"
                                        />
                                      )}
                                    </>
                                  ) : filtering && row.showingChildren ? (
                                    <>
                                      <ChevronRight
                                        aria-hidden="true"
                                        className="size-3.5 rotate-90 text-muted-foreground"
                                      />
                                      <span
                                        aria-hidden="true"
                                        className="absolute top-[calc(50%+10px)] -bottom-px left-3 w-px bg-border"
                                      />
                                    </>
                                  ) : (
                                    row.depth > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="absolute top-1/2 right-1.5 left-0 h-px bg-border"
                                      />
                                    )
                                  )}
                                </span>
                              </div>
                              <button
                                type="button"
                                title={row.trail ? `${row.trail} / ${row.title}` : row.title}
                                className="flex h-full min-w-0 flex-1 items-center gap-3 text-left outline-none"
                                onClick={() => onSelect(row.id)}
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2 pl-1">
                                  <PageIcon icon={row.icon} className="size-4 text-sm" />
                                  <span
                                    className={cn(
                                      "min-w-0 truncate",
                                      row.depth === 0 ? "font-medium" : "font-normal",
                                      !row.matched && "text-muted-foreground",
                                    )}
                                  >
                                    <HighlightedText text={row.title} terms={terms} />
                                  </span>
                                  {row.descendantCount > 0 && (
                                    <span
                                      title={t("notes.library.descendantCount", {
                                        count: row.descendantCount,
                                      })}
                                      className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular-nums"
                                    >
                                      {row.descendantCount}
                                    </span>
                                  )}
                                </div>
                                <div className="hidden w-44 shrink-0 truncate text-xs text-muted-foreground @[540px]:block @[760px]:w-56">
                                  {row.trail ? (
                                    <span title={row.trail}>
                                      <HighlightedText text={row.trail} terms={terms} />
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground/50">—</span>
                                  )}
                                </div>
                                {showUpdatedAt && (
                                  <div className="hidden w-28 shrink-0 text-right text-xs text-muted-foreground tabular-nums @[720px]:block">
                                    {updated ? (
                                      <span title={updated.full}>{updated.short}</span>
                                    ) : (
                                      <span className="text-muted-foreground/50">—</span>
                                    )}
                                  </div>
                                )}
                              </button>
                            </div>
                            <div className="flex w-14 shrink-0 items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 has-[button[aria-expanded='true']]:opacity-100">
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label={t("notes.sidebar.newSubpageInAria", {
                                  title: row.title,
                                })}
                                title={t("notes.sidebar.newSubpage")}
                                className="hover:bg-foreground/10!"
                                onClick={() => onCreate(row.id)}
                              >
                                <Plus />
                              </Button>
                              <RowMenuButton
                                actions={actions}
                                label={t("notes.library.moreActionsAria", { title: row.title })}
                              />
                            </div>
                          </li>
                        </RowContextMenu>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </ScrollShadow>
    </div>
  );
}
