import type { PageSearchHit, PageTreeNode } from "@sololab/desktop/api";
import {
  ArrowLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  FolderInput,
  Library,
  NotebookText,
  Plus,
  SquarePen,
  Trash2,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import { Kbd } from "../../components/ui/kbd.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";
import { RowContextMenu } from "../coding/row-actions.tsx";
import { PageIcon } from "./page-icon.tsx";
import { collectParentIds, type DropZone, dropPlacement, pageTitle } from "./page-tree.ts";
import { HighlightedText, PageTreeRow } from "./page-tree-row.tsx";

/** 拖动时带着的数据类型。只认自己的，别处拖进来的文字、文件不当成移动。 */
const DRAG_TYPE = "application/x-sololab-page";
// 展开了哪些页面记在本机，重开 App 还是原样。
const EXPANDED_KEY = "sololab.notes.expanded";

function readExpanded(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * 笔记页的左栏：顶部是常驻搜索框、新建页面和库入口，中间是页面树，底部是废纸篓的入口；搜索框里有字时换成搜索结果。
 * 只管显示和把操作报给外面，读写页面由 notes-page.tsx 做。
 *
 * 页面里能再放页面。有子页面的行悬停时图标变箭头，点箭头展开，点标题打开（只打开页面，不自动展开上级）。
 * 挪动有两条路：右键「移到…」，或者直接拖。拖到一行的中间是放进它里面，
 * 拖到上、下边缘是排到它前面、后面，拖到空白处是挪到最外层的最后。
 */
export function NotesSidebar({
  className,
  tree,
  selectedId,
  query,
  onQueryChange,
  results,
  onSelect,
  onOpenInNewTab,
  onCreate,
  onRemove,
  onRequestMove,
  onMove,
  libraryOpen = false,
  onOpenLibrary,
  trashOpen = false,
  onOpenTrash,
  topBar,
  onBack,
  footer,
}: {
  className?: string;
  tree: PageTreeNode[];
  selectedId?: string;
  /** 搜索框里的字。 */
  query: string;
  onQueryChange: (query: string) => void;
  /** 搜索结果。不传是没在搜，显示页面树。 */
  results?: PageSearchHit[];
  onSelect: (id: string) => void;
  /** 传了则在右键菜单显示「在新标签页打开」。 */
  onOpenInNewTab?: (id: string) => void;
  /** 新建页面。parentId 不传就建在最外层。 */
  onCreate: (parentId?: string) => void;
  onRemove: (id: string) => void;
  /** 右键点了「移到…」，外面弹出选页面的弹窗。 */
  onRequestMove: (id: string) => void;
  /** 拖完了：挪到 parentId 下面（null 是最外层），排第 index 个；不给就排最后。 */
  onMove: (id: string, parentId: string | null, index?: number) => void;
  /** 正文的位置现在显示的是不是库视图。是的话顶部的「库」入口显示成选中。 */
  libraryOpen?: boolean;
  onOpenLibrary: () => void;
  /** 正文的位置现在显示的是不是废纸篓。是的话底部的入口显示成选中。 */
  trashOpen?: boolean;
  onOpenTrash: () => void;
  /** 独立笔记页顶部的窗口控制区（交通灯 + 折叠侧栏按钮）。 */
  topBar?: ReactNode;
  /** 独立笔记页下钻视图时传入，顶部展示返回按钮。 */
  onBack?: () => void;
  /** 独立笔记页底部挂载统一设置/截屏工具栏。 */
  footer?: ReactNode;
}) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(readExpanded);
  const updateExpanded = (change: (ids: Set<string>) => void) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      change(next);
      try {
        localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]));
      } catch {
        // 存不了就只在这次打开里记着。
      }
      return next;
    });

  // 正在拖的页面，和它现在悬在哪一行的哪个位置（id 是 null 表示悬在空白处）。
  const [dragging, setDragging] = useState<string>();
  const [drop, setDrop] = useState<{ id: string | null; zone: DropZone }>();
  const terms = query.trim().split(/\s+/).filter(Boolean);

  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "k"
      )
        return;
      const input = searchInput.current;
      if (!input?.getClientRects().length) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);
  const parentIds = collectParentIds(tree);
  const allExpanded = parentIds.length > 0 && parentIds.every((id) => expanded.has(id));
  const expandLabel = allExpanded ? t("notes.sidebar.collapseAll") : t("notes.sidebar.expandAll");
  const endDrag = () => {
    setDragging(undefined);
    setDrop(undefined);
  };

  /** 一行能被拖走，也能接住拖过来的页面。 */
  const dragProps = (id: string) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(DRAG_TYPE, id);
      event.dataTransfer.effectAllowed = "move";
      setDragging(id);
    },
    onDragEnd: endDrag,
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!dragging) return;
      const box = event.currentTarget.getBoundingClientRect();
      const offset = (event.clientY - box.top) / box.height;
      const zone: DropZone = offset < 0.25 ? "before" : offset > 0.75 ? "after" : "inside";
      event.stopPropagation();
      if (!dropPlacement(tree, dragging, id, zone)) return setDrop(undefined);
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDrop((current) => (current?.id === id && current.zone === zone ? current : { id, zone }));
    },
    onDragLeave: () => setDrop((current) => (current?.id === id ? undefined : current)),
    onDrop: (event: DragEvent) => {
      const placement =
        dragging && drop?.id === id ? dropPlacement(tree, dragging, id, drop.zone) : undefined;
      if (!dragging || !placement) return;
      event.preventDefault();
      event.stopPropagation();
      onMove(dragging, placement.parentId, placement.index);
      // 放进了一页里面：把它展开，不然刚挪进去的页面就看不见了。
      if (drop?.zone === "inside") updateExpanded((ids) => ids.add(id));
      endDrag();
    },
  });

  const rows = (nodes: PageTreeNode[], depth: number) =>
    nodes.map((node) => {
      const open = expanded.has(node.id);
      const zone = drop?.id === node.id ? drop.zone : undefined;
      const title = pageTitle(node.title);
      return (
        <div key={node.id} className="flex flex-col gap-0.5">
          <RowContextMenu
            actions={[
              ...(onOpenInNewTab
                ? [
                    {
                      key: "open-in-new-tab",
                      label: t("notes.sidebar.openInNewTab"),
                      icon: ExternalLink,
                      onSelect: () => onOpenInNewTab(node.id),
                    },
                  ]
                : []),
              {
                key: "create",
                label: t("notes.sidebar.newSubpage"),
                icon: SquarePen,
                separatorBefore: Boolean(onOpenInNewTab),
                onSelect: () => {
                  updateExpanded((ids) => ids.add(node.id));
                  onCreate(node.id);
                },
              },
              {
                key: "move",
                label: t("notes.sidebar.moveTo"),
                icon: FolderInput,
                onSelect: () => onRequestMove(node.id),
              },
              {
                key: "remove",
                label: t("notes.sidebar.moveToTrash"),
                icon: Trash2,
                destructive: true,
                separatorBefore: true,
                onSelect: () => onRemove(node.id),
              },
            ]}
          >
            <PageTreeRow
              title={title}
              icon={node.icon}
              depth={depth}
              hasChildren={node.children.length > 0}
              expanded={open}
              selected={node.id === selectedId}
              className={cn(
                "h-8",
                zone === "inside" && "bg-accent ring-1 ring-ring ring-inset",
                // 排到前面、后面时，在这一行的上边或下边画一条线。
                zone === "before" &&
                  "before:absolute before:inset-x-0 before:-top-0.5 before:h-0.5 before:rounded-full before:bg-ring",
                zone === "after" &&
                  "after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-ring",
              )}
              onToggle={() =>
                updateExpanded((ids) => {
                  if (!ids.delete(node.id)) ids.add(node.id);
                })
              }
              onOpen={() => onSelect(node.id)}
              action={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("notes.sidebar.newSubpageInAria", { title })}
                  title={t("notes.sidebar.newSubpage")}
                  className="hover:bg-foreground/10!"
                  onClick={() => {
                    updateExpanded((ids) => ids.add(node.id));
                    onCreate(node.id);
                  }}
                >
                  <Plus />
                </Button>
              }
              {...dragProps(node.id)}
            />
          </RowContextMenu>
          {open && node.children.length > 0 && rows(node.children, depth + 1)}
        </div>
      );
    });

  return (
    <aside
      data-surface="sidebar"
      aria-label={t("notes.sidebar.aria")}
      className={cn("flex h-full min-h-0 w-64 shrink-0 flex-col bg-sidebar", className)}
    >
      {topBar}
      {onBack && (
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-sidebar-border px-2.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-[13px] font-normal text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            onClick={onBack}
          >
            <ArrowLeft className="size-3.5" />
            {t("shell.nav.back")}
          </Button>
          <span className="flex items-center gap-1.5 pr-1.5 text-xs font-medium text-text-tertiary">
            <NotebookText aria-hidden="true" className="size-3.5" />
            {t("shell.nav.notes")}
          </span>
        </div>
      )}
      <div className="flex shrink-0 flex-col gap-3 px-3 pt-3 pb-4">
        <InputGroup className="h-9">
          <InputGroupInput
            ref={searchInput}
            type="search"
            placeholder={t("notes.sidebar.searchPlaceholder")}
            aria-label={t("notes.sidebar.searchAria")}
            aria-keyshortcuts="Meta+K Control+K"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onQueryChange("");
              }
            }}
          />
          <InputGroupAddon align="inline-end">
            <Kbd>⌘K</Kbd>
          </InputGroupAddon>
        </InputGroup>
        <div className="flex flex-col gap-0.5">
          <Button
            variant="ghost"
            aria-label={t("notes.newPage")}
            className="h-9 w-full justify-start gap-2 px-1.5 font-normal"
            onClick={() => onCreate()}
          >
            <SquarePen className="size-4" /> {t("notes.newPage")}
          </Button>
          <Button
            variant="ghost"
            aria-label={t("notes.sidebar.library")}
            aria-current={libraryOpen || undefined}
            className={cn(
              "h-9 w-full justify-start gap-2 px-1.5 font-normal",
              libraryOpen && "bg-accent",
            )}
            onClick={onOpenLibrary}
          >
            <Library className="size-4" /> {t("notes.sidebar.library")}
          </Button>
        </div>
      </div>
      <div className="group/pages flex h-8 shrink-0 items-center justify-between px-4.5 pb-1">
        <h2 className="text-xs font-medium text-muted-foreground">
          {t("notes.sidebar.pagesHeading")}
        </h2>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={expandLabel}
                disabled={!parentIds.length}
                className="opacity-0 group-hover/pages:opacity-100 focus-visible:opacity-100"
                onClick={() =>
                  updateExpanded((ids) => {
                    ids.clear();
                    if (!allExpanded) for (const id of parentIds) ids.add(id);
                  })
                }
              >
                {allExpanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="whitespace-nowrap">
              {expandLabel}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto overscroll-y-contain px-3 pb-4">
        {results ? (
          <section
            aria-label={t("notes.sidebar.searchResultsAria")}
            className="flex flex-col gap-1"
          >
            {results.length ? (
              results.map((hit) => (
                <RowContextMenu
                  key={hit.id}
                  actions={
                    onOpenInNewTab
                      ? [
                          {
                            key: "open-in-new-tab",
                            label: t("notes.sidebar.openInNewTab"),
                            icon: ExternalLink,
                            onSelect: () => onOpenInNewTab(hit.id),
                          },
                        ]
                      : []
                  }
                >
                  <button
                    type="button"
                    aria-current={hit.id === selectedId || undefined}
                    className={cn(
                      "flex w-full min-w-0 flex-col gap-0.5 rounded-sm px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent",
                      hit.id === selectedId && "bg-accent",
                    )}
                    onClick={() => onSelect(hit.id)}
                  >
                    <span className="flex w-full min-w-0 items-center gap-1.5 text-sm">
                      <PageIcon icon={hit.icon} />
                      <span className="truncate">
                        <HighlightedText text={pageTitle(hit.title)} terms={terms} />
                      </span>
                    </span>
                    {hit.snippet && (
                      <span className="line-clamp-2 text-xs text-muted-foreground">
                        <HighlightedText text={hit.snippet} terms={terms} />
                      </span>
                    )}
                  </button>
                </RowContextMenu>
              ))
            ) : (
              <p className="px-2 py-1 text-sm text-muted-foreground">
                {t("notes.sidebar.noSearchResults")}
              </p>
            )}
          </section>
        ) : (
          // 拖到树的空白处，就是挪到最外层的最后。
          <section
            aria-label={t("notes.sidebar.treeAria")}
            className={cn(
              "flex min-h-24 flex-1 flex-col gap-0.5 rounded-sm",
              drop?.id === null && "ring-1 ring-ring ring-inset",
            )}
            onDragOver={(event) => {
              if (!dragging) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setDrop((current) => (current?.id === null ? current : { id: null, zone: "inside" }));
            }}
            onDragLeave={() => setDrop((current) => (current?.id === null ? undefined : current))}
            onDrop={(event) => {
              if (!dragging) return;
              event.preventDefault();
              onMove(dragging, null);
              endDrag();
            }}
          >
            {tree.length ? (
              rows(tree, 0)
            ) : (
              <p className="px-2 py-1 text-sm text-muted-foreground">{t("notes.sidebar.empty")}</p>
            )}
          </section>
        )}
      </div>
      <div className="shrink-0 px-3 pt-2 pb-3">
        <Button
          variant="ghost"
          aria-current={trashOpen || undefined}
          className={cn("w-full justify-start", trashOpen && "bg-accent")}
          onClick={onOpenTrash}
        >
          <Trash2 />
          {t("notes.sidebar.trash")}
        </Button>
      </div>
      {footer}
    </aside>
  );
}
