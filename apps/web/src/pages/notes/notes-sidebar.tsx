import type { NoteSearchHit, NoteTreeNode } from "@sololab/desktop/api";
import { FolderOpen, FolderSync, Search, SquarePen, Trash2 } from "lucide-react";
import { useState } from "react";
import { FileTreeRow } from "../../components/file-tree.tsx";
import { Button } from "../../components/ui/button.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import { cn } from "../../lib/utils.ts";
import { type RowAction, RowContextMenu, RowMenuButton } from "../coding/row-actions.tsx";

/**
 * 笔记页的左栏：上面是「新笔记」和搜索框，下面是笔记库的树；搜索框里有字时换成搜索结果。
 * 只管显示和把操作报给外面，读写笔记由 notes-page.tsx 做。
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

  const vaultActions: RowAction[] = [
    { key: "reveal", label: "在 Finder 里显示", icon: FolderOpen, onSelect: onRevealVault },
    { key: "change", label: "换一个笔记库文件夹", icon: FolderSync, onSelect: onChangeVault },
  ];

  const rows = (nodes: NoteTreeNode[], depth: number) =>
    nodes.map((node) => {
      if (node.kind === "note") {
        return (
          <RowContextMenu
            key={node.path}
            actions={[
              {
                key: "remove",
                label: "移到废纸篓",
                icon: Trash2,
                destructive: true,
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
            />
          </RowContextMenu>
        );
      }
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
            ]}
          >
            <FileTreeRow
              name={node.name}
              path={node.path}
              depth={depth}
              isDirectory
              expanded={expanded}
              onClick={() => toggle(node.path)}
            />
          </RowContextMenu>
          {expanded && rows(node.children, depth + 1)}
        </div>
      );
    });

  return (
    <aside
      aria-label="笔记列表"
      className={cn("flex h-full min-h-0 w-64 shrink-0 flex-col bg-sidebar", className)}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto overscroll-y-contain px-3 py-4">
        <Button
          variant="ghost"
          className="w-full justify-start gap-2 hover:bg-foreground/20!"
          onClick={() => onCreate()}
        >
          <SquarePen /> 新笔记
        </Button>
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            placeholder="搜索笔记"
            aria-label="搜索笔记"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </InputGroup>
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
                  <span className="truncate text-sm">{hit.title}</span>
                  {hit.snippet && (
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {hit.snippet}
                    </span>
                  )}
                </button>
              ))
            ) : (
              <p className="px-2 py-1 text-sm text-muted-foreground">没搜到</p>
            )}
          </section>
        ) : (
          <section className="flex flex-col gap-1">
            <div className="flex h-7 items-center justify-between gap-2 pl-2">
              <h2 className="min-w-0 truncate text-xs text-muted-foreground" title={vaultName}>
                {vaultName}
              </h2>
              <RowMenuButton actions={vaultActions} label="笔记库选项" />
            </div>
            {tree.length ? (
              rows(tree, 0)
            ) : (
              <p className="px-2 py-1 text-sm text-muted-foreground">还没有笔记</p>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
