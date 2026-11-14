import type { NoteSearchHit, NoteTreeNode } from "@sololab/desktop/api";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronUp,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderSync,
  Pencil,
  Search,
  SquarePen,
  Trash2,
} from "lucide-react";
import { type DragEvent, type ReactNode, useCallback, useRef, useState } from "react";
import { FileTreeRow } from "../../components/file-tree.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import { cn } from "../../lib/utils.ts";
import { RowContextMenu } from "../coding/row-actions.tsx";
import { canMoveTo, type MoveItem } from "./notes-dialogs.tsx";

/** 拖动时带着的数据类型。只认自己的，别处拖进来的文字、文件不当成移动。 */
const DRAG_TYPE = "application/x-sololab-note";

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
 * 笔记页的左栏：顶部是操作栏，中间是笔记树，底部是笔记库切换入口；搜索框里有字时换成搜索结果。
 * 只管显示和把操作报给外面，读写笔记由 notes-page.tsx 做。
 *
 * 移动有两条路：右键「移到…」，或者直接把一行拖到某个文件夹上（拖到空白处是挪到最外层）。
 */
export function NotesSidebar({
  className,
  vaultName,
  tree,
  selectedPath,
  query,
  onQueryChange,
  results,
  onSelect,
  onCreate,
  onRemove,
  onCreateFolder,
  onRenameFolder,
  onRemoveFolder,
  onRequestMove,
  onMove,
  onChangeVault,
  onRevealVault,
}: {
  className?: string;
  /** 笔记库文件夹的名字，显示在树的上面。 */
  vaultName: string;
  tree: NoteTreeNode[];
  selectedPath?: string;
  /** 搜索框里的字。 */
  query: string;
  onQueryChange: (query: string) => void;
  /** 搜索结果。不传是没在搜，显示笔记树。 */
  results?: NoteSearchHit[];
  onSelect: (path: string) => void;
  /** 新建笔记。folder 不传就建在笔记库最外层。 */
  onCreate: (folder?: string) => void;
  onRemove: (path: string) => void;
  /** 新建文件夹。parent 不传就建在最外层。外面负责问名字。 */
  onCreateFolder: (parent?: string) => void;
  onRenameFolder: (path: string) => void;
  onRemoveFolder: (path: string) => void;
  /** 右键点了「移到…」，外面弹出选文件夹的弹窗。 */
  onRequestMove: (item: MoveItem) => void;
  /** 拖到了某个文件夹上（"" 是最外层），直接挪。 */
  onMove: (item: MoveItem, folder: string) => void;
  onChangeVault: () => void;
  onRevealVault: () => void;
}) {
  // 记的是收起来的文件夹：新出现的文件夹默认展开。
  const [collapsed, setCollapsed] = useState(() => new Set<string>());
  const toggle = (path: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  // 正在拖的东西，和它现在悬在哪个文件夹上（"" 是最外层）。
  const [dragging, setDragging] = useState<MoveItem>();
  const [dropTarget, setDropTarget] = useState<string>();
  const terms = query.trim().split(/\s+/).filter(Boolean);

  const [searchOpen, setSearchOpen] = useState(Boolean(query));
  const searchButton = useRef<HTMLButtonElement>(null);
  const focusSearch = useCallback((input: HTMLInputElement | null) => input?.focus(), []);
  const folderPaths: string[] = [];
  const collectFolders = (nodes: NoteTreeNode[]) => {
    for (const node of nodes) {
      if (node.kind === "folder") {
        folderPaths.push(node.path);
        collectFolders(node.children);
      }
    }
  };
  collectFolders(tree);
  const allCollapsed = folderPaths.length > 0 && folderPaths.every((path) => collapsed.has(path));
  const expandLabel = allCollapsed ? "全部展开" : "全部折叠";
  const closeSearch = () => {
    onQueryChange("");
    setSearchOpen(false);
    searchButton.current?.focus();
  };

  /** 一行能被拖走。 */
  const draggable = (item: MoveItem) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
      event.dataTransfer.effectAllowed = "move";
      setDragging(item);
    },
    onDragEnd: () => {
      setDragging(undefined);
      setDropTarget(undefined);
    },
  });

  /** 一个地方能接住拖过来的东西，挪进 folder。 */
  const droppable = (folder: string) => ({
    onDragOver: (event: DragEvent) => {
      if (!dragging || !canMoveTo(dragging, folder)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      setDropTarget(folder);
    },
    onDragLeave: () => setDropTarget((current) => (current === folder ? undefined : current)),
    onDrop: (event: DragEvent) => {
      if (!dragging || !canMoveTo(dragging, folder)) return;
      event.preventDefault();
      event.stopPropagation();
      onMove(dragging, folder);
      setDragging(undefined);
      setDropTarget(undefined);
    },
  });

  const rows = (nodes: NoteTreeNode[], depth: number) =>
    nodes.map((node) => {
      if (node.kind === "note") {
        const item: MoveItem = { kind: "note", path: node.path };
        return (
          <RowContextMenu
            key={node.path}
            actions={[
              {
                key: "move",
                label: "移到…",
                icon: FolderInput,
                onSelect: () => onRequestMove(item),
              },
              {
                key: "remove",
                label: "移到废纸篓",
                icon: Trash2,
                destructive: true,
                separatorBefore: true,
                onSelect: () => onRemove(node.path),
              },
            ]}
          >
            <FileTreeRow
              name={node.title}
              path={node.path}
              depth={depth}
              isDirectory={false}
              selected={node.path === selectedPath}
              onClick={() => onSelect(node.path)}
              {...draggable(item)}
            />
          </RowContextMenu>
        );
      }
      const item: MoveItem = { kind: "folder", path: node.path };
      const expanded = !collapsed.has(node.path);
      return (
        <div key={node.path} className="flex flex-col">
          <RowContextMenu
            actions={[
              {
                key: "create",
                label: "在这里新建笔记",
                icon: SquarePen,
                onSelect: () => onCreate(node.path),
              },
              {
                key: "folder",
                label: "新建子文件夹",
                icon: FolderPlus,
                onSelect: () => onCreateFolder(node.path),
              },
              {
                key: "rename",
                label: "重命名",
                icon: Pencil,
                separatorBefore: true,
                onSelect: () => onRenameFolder(node.path),
              },
              {
                key: "move",
                label: "移到…",
                icon: FolderInput,
                onSelect: () => onRequestMove(item),
              },
              {
                key: "remove",
                label: "移到废纸篓",
                icon: Trash2,
                destructive: true,
                separatorBefore: true,
                onSelect: () => onRemoveFolder(node.path),
              },
            ]}
          >
            <FileTreeRow
              name={node.name}
              path={node.path}
              depth={depth}
              isDirectory
              expanded={expanded}
              className={cn(dropTarget === node.path && "bg-accent ring-1 ring-ring ring-inset")}
              onClick={() => toggle(node.path)}
              {...draggable(item)}
              {...droppable(node.path)}
            />
          </RowContextMenu>
          {expanded && rows(node.children, depth + 1)}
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
            <Button variant="default" size="sm" aria-label="新笔记" onClick={() => onCreate()}>
              <SquarePen /> 新笔记
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="新目录"
                  onClick={() => onCreateFolder()}
                >
                  <FolderPlus />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="whitespace-nowrap">
                {"新目录"}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={expandLabel}
                  disabled={!folderPaths.length}
                  onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(folderPaths))}
                >
                  {allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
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
                  key={hit.path}
                  type="button"
                  title={hit.path}
                  aria-current={hit.path === selectedPath || undefined}
                  className={cn(
                    "flex w-full min-w-0 flex-col gap-0.5 rounded-sm px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent",
                    hit.path === selectedPath && "bg-accent",
                  )}
                  onClick={() => onSelect(hit.path)}
                >
                  <span className="truncate text-sm">
                    <Highlighted text={hit.title} terms={terms} />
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
          // 拖到树的空白处，就是挪到最外层。
          <section
            aria-label="笔记树"
            className={cn(
              "flex min-h-24 flex-1 flex-col gap-1 rounded-sm",
              dropTarget === "" && "ring-1 ring-ring ring-inset",
            )}
            {...droppable("")}
          >
            {tree.length ? (
              rows(tree, 0)
            ) : (
              <p className="px-2 py-1 text-sm text-muted-foreground">还没有笔记</p>
            )}
          </section>
        )}
      </div>
      <div className="shrink-0 px-3 pb-3 pt-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="w-full justify-start" title={vaultName}>
              <FolderOpen />
              <span className="min-w-0 flex-1 truncate text-left">{vaultName}</span>
              <ChevronUp />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            className="w-max min-w-44 whitespace-nowrap"
          >
            <DropdownMenuItem onSelect={onChangeVault}>
              <FolderSync /> 切换笔记目录
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRevealVault}>
              <FolderOpen /> 在 Finder 里显示
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
