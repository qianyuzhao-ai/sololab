import type { PageSearchHit, PageTreeNode } from "@sololab/desktop/api";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  FolderInput,
  Plus,
  Search,
  SquarePen,
  Trash2,
} from "lucide-react";
import { type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import { cn } from "../../lib/utils.ts";
import { RowContextMenu } from "../coding/row-actions.tsx";
import { PageIcon } from "./page-icon.tsx";
import { type DropZone, dropPlacement, findTrail, pageTitle } from "./page-tree.ts";
import { PageTreeRow } from "./page-tree-row.tsx";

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

/** 把命中的词标出来。terms 是搜索框里用空格隔开的那几个词。 */
function Highlighted({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (!terms.length) return text;
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // 用带括号的正则切开：奇数位就是命中的词。
  const parts = text.split(new RegExp(`(${escaped.join("|")})`, "gi"));
  let offset = 0;
  return parts.map((part, index) => {
    const key = offset;
    offset += part.length;
    return index % 2 ? (
      <mark key={key} className="rounded-xs bg-amber-200 text-foreground dark:bg-amber-500/40">
        {part}
      </mark>
    ) : (
      part
    );
  });
}

/**
 * 笔记页的左栏：顶部是操作栏，中间是页面树，底部是废纸篓的入口；搜索框里有字时换成搜索结果。
 * 只管显示和把操作报给外面，读写页面由 notes-page.tsx 做。
 *
 * 页面里能再放页面。有子页面的行前面有箭头，点箭头展开，点标题打开。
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
  onCreate,
  onRemove,
  onRequestMove,
  onMove,
  trashOpen = false,
  onOpenTrash,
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
  /** 新建页面。parentId 不传就建在最外层。 */
  onCreate: (parentId?: string) => void;
  onRemove: (id: string) => void;
  /** 右键点了「移到…」，外面弹出选页面的弹窗。 */
  onRequestMove: (id: string) => void;
  /** 拖完了：挪到 parentId 下面（null 是最外层），排第 index 个；不给就排最后。 */
  onMove: (id: string, parentId: string | null, index?: number) => void;
  /** 正文的位置现在显示的是不是废纸篓。是的话底部的入口显示成选中。 */
  trashOpen?: boolean;
  onOpenTrash: () => void;
}) {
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
  // 开着的那一页要看得见：把它的上级页面都展开。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在换了一页时展开一次，之后人可以自己收起来。
  useEffect(() => {
    const parents = selectedId ? findTrail(tree, selectedId)?.slice(0, -1) : undefined;
    if (parents?.some((page) => !expanded.has(page.id))) {
      updateExpanded((ids) => {
        for (const page of parents) ids.add(page.id);
      });
    }
  }, [selectedId, tree]);

  // 正在拖的页面，和它现在悬在哪一行的哪个位置（id 是 null 表示悬在空白处）。
  const [dragging, setDragging] = useState<string>();
  const [drop, setDrop] = useState<{ id: string | null; zone: DropZone }>();
  const terms = query.trim().split(/\s+/).filter(Boolean);

  const [searchOpen, setSearchOpen] = useState(Boolean(query));
  const searchButton = useRef<HTMLButtonElement>(null);
  const focusSearch = useCallback((input: HTMLInputElement | null) => input?.focus(), []);
  const parentIds: string[] = [];
  const collectParents = (nodes: PageTreeNode[]) => {
    for (const node of nodes) {
      if (!node.children.length) continue;
      parentIds.push(node.id);
      collectParents(node.children);
    }
  };
  collectParents(tree);
  const allExpanded = parentIds.length > 0 && parentIds.every((id) => expanded.has(id));
  const expandLabel = allExpanded ? "全部折叠" : "全部展开";
  const closeSearch = () => {
    onQueryChange("");
    setSearchOpen(false);
    searchButton.current?.focus();
  };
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
        <div key={node.id} className="flex flex-col gap-1">
          <RowContextMenu
            actions={[
              {
                key: "create",
                label: "新建子页面",
                icon: SquarePen,
                onSelect: () => {
                  updateExpanded((ids) => ids.add(node.id));
                  onCreate(node.id);
                },
              },
              {
                key: "move",
                label: "移到…",
                icon: FolderInput,
                onSelect: () => onRequestMove(node.id),
              },
              {
                key: "remove",
                label: "移到废纸篓",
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
                  aria-label={`在「${title}」里新建子页面`}
                  title="新建子页面"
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
      aria-label="笔记列表"
      className={cn("flex h-full min-h-0 w-64 shrink-0 flex-col bg-sidebar", className)}
    >
      <div className="flex shrink-0 flex-col gap-2 px-3 pt-4 pb-4">
        <TooltipProvider>
          <fieldset className="flex items-center gap-1" aria-label="笔记操作">
            <Button variant="default" size="sm" aria-label="新页面" onClick={() => onCreate()}>
              <SquarePen /> 新页面
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={expandLabel}
                  disabled={!parentIds.length}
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
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  ref={searchButton}
                  variant="ghost"
                  size="icon-sm"
                  aria-label={searchOpen ? "收起搜索" : "搜索笔记"}
                  aria-expanded={searchOpen}
                  onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
                >
                  <Search />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="whitespace-nowrap">
                {searchOpen ? "收起搜索" : "搜索笔记"}
              </TooltipContent>
            </Tooltip>
          </fieldset>
        </TooltipProvider>
        {searchOpen && (
          <InputGroup>
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              ref={focusSearch}
              type="search"
              placeholder="搜索笔记"
              aria-label="搜索笔记"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeSearch();
                }
              }}
            />
          </InputGroup>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto overscroll-y-contain px-3 pb-4">
        {results ? (
          <section aria-label="搜索结果" className="flex flex-col gap-1">
            {results.length ? (
              results.map((hit) => (
                <button
                  key={hit.id}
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
                      <Highlighted text={pageTitle(hit.title)} terms={terms} />
                    </span>
                  </span>
                  {hit.snippet && (
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      <Highlighted text={hit.snippet} terms={terms} />
                    </span>
                  )}
                </button>
              ))
            ) : (
              <p className="px-2 py-1 text-sm text-muted-foreground">没搜到</p>
            )}
          </section>
        ) : (
          // 拖到树的空白处，就是挪到最外层的最后。
          <section
            aria-label="页面树"
            className={cn(
              "flex min-h-24 flex-1 flex-col gap-1 rounded-sm",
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
              <p className="px-2 py-1 text-sm text-muted-foreground">还没有页面</p>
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
          废纸篓
        </Button>
      </div>
    </aside>
  );
}
