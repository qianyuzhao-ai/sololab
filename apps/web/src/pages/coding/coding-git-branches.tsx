import type { GitRefEntry, GitRepoOverview } from "@sololab/desktop/api";
import {
  ChevronRight,
  Copy,
  Eye,
  Folder,
  FolderOpen,
  GitBranch,
  Globe,
  Layers,
  Search,
  Tag,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import {
  type BranchTreeNode,
  buildBranchTree,
  collectBranchFolderIds,
} from "../../lib/coding/git-tree.ts";
import { cn } from "../../lib/utils.ts";

function copyText(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

/** 左侧分支与标签导航栏：按本地、远程、标签分组建树，支持搜索、筛选提交树与右键切换分支。 */
export function CodingGitBranches({
  overview,
  selectedRef,
  onSelectRef,
  onSwitchBranch,
  switching = false,
  className,
}: {
  overview?: GitRepoOverview;
  selectedRef: string;
  onSelectRef: (ref: string) => void;
  onSwitchBranch?: (refEntry: GitRefEntry) => void;
  switching?: boolean;
  className?: string;
}) {
  const [filter, setFilter] = useState("");
  const [localOpen, setLocalOpen] = useState(true);
  const [remoteOpen, setRemoteOpen] = useState(true);
  const [tagsOpen, setTagsOpen] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const autoExpandedRef = useRef(new Set<string>());

  const query = filter.trim().toLowerCase();

  const filteredLocal = useMemo(() => {
    const items = overview?.localBranches ?? [];
    if (!query) return items;
    return items.filter((entry) => entry.name.toLowerCase().includes(query));
  }, [overview?.localBranches, query]);

  const filteredRemote = useMemo(() => {
    const items = overview?.remoteBranches ?? [];
    if (!query) return items;
    return items.filter(
      (entry) =>
        entry.name.toLowerCase().includes(query) ||
        (entry.shortName?.toLowerCase().includes(query) ?? false),
    );
  }, [overview?.remoteBranches, query]);

  const filteredTags = useMemo(() => {
    const items = overview?.tags ?? [];
    if (!query) return items;
    return items.filter((entry) => entry.name.toLowerCase().includes(query));
  }, [overview?.tags, query]);

  const localTree = useMemo(() => buildBranchTree(filteredLocal, "local"), [filteredLocal]);
  const remoteTree = useMemo(() => buildBranchTree(filteredRemote, "remote"), [filteredRemote]);

  // 初次拿到远端分组（比如 origin）及带斜杠的当前本地分支（比如 feat/my-branch）时，自动展开对应父目录。
  useEffect(() => {
    const candidates: string[] = [];
    for (const node of remoteTree) {
      if (node.type === "folder") candidates.push(node.id);
    }
    if (overview?.currentBranch) {
      const segments = overview.currentBranch.split("/").filter(Boolean);
      let acc = "local";
      for (let i = 0; i < segments.length - 1; i += 1) {
        acc = `${acc}/${segments[i]}`;
        candidates.push(acc);
      }
    }
    const toOpen = candidates.filter((id) => !autoExpandedRef.current.has(id));
    if (toOpen.length === 0) return;
    for (const id of toOpen) autoExpandedRef.current.add(id);
    setExpandedFolders((previous) => {
      const next = new Set(previous);
      for (const id of toOpen) next.add(id);
      return next;
    });
  }, [overview?.currentBranch, remoteTree]);

  const searchExpanded = useMemo(() => {
    if (!query) return null;
    return new Set([...collectBranchFolderIds(localTree), ...collectBranchFolderIds(remoteTree)]);
  }, [localTree, query, remoteTree]);

  const isFolderExpanded = (id: string) =>
    searchExpanded ? searchExpanded.has(id) : expandedFolders.has(id);

  const toggleFolder = (id: string) => {
    setExpandedFolders((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const headSummary = overview?.currentBranch
    ? overview.currentBranch
    : overview?.headShort
      ? `游离 ${overview.headShort}`
      : "当前分支";

  const hasAnyMatches =
    filteredLocal.length > 0 || filteredRemote.length > 0 || filteredTags.length > 0;

  return (
    <nav
      aria-label="分支与标签"
      className={cn("flex h-full min-h-0 flex-col bg-background", className)}
    >
      <div className="shrink-0 p-2">
        <InputGroup className="h-7">
          <InputGroupAddon>
            <Search aria-hidden="true" className="size-3.5" />
          </InputGroupAddon>
          <InputGroupInput
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setFilter("");
            }}
            placeholder="筛选分支或标签…"
            aria-label="筛选分支或标签"
            className="text-xs"
          />
          {filter && (
            <InputGroupAddon align="inline-end">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="清空分支筛选"
                onClick={() => setFilter("")}
                className="size-5"
              >
                <X aria-hidden="true" className="size-3" />
              </Button>
            </InputGroupAddon>
          )}
        </InputGroup>
      </div>

      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-1.5 pb-2">
        {!query && (
          <div className="mb-1 flex flex-col gap-0.5">
            <button
              type="button"
              aria-current={selectedRef === "all" ? "true" : undefined}
              onClick={() => onSelectRef("all")}
              className={cn(
                "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm px-2 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
                selectedRef === "all" && "bg-accent font-medium text-foreground",
              )}
            >
              <Layers aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">全部分支</span>
            </button>
            <button
              type="button"
              aria-current={selectedRef === "HEAD" ? "true" : undefined}
              onClick={() => onSelectRef("HEAD")}
              title={`HEAD (${headSummary})`}
              className={cn(
                "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm px-2 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
                selectedRef === "HEAD" && "bg-accent font-medium text-foreground",
              )}
            >
              <GitBranch aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="shrink-0 font-medium">HEAD</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">({headSummary})</span>
            </button>
          </div>
        )}

        {query && !hasAnyMatches && (
          <p className="px-2 py-3 text-xs text-muted-foreground">没有匹配的分支或标签</p>
        )}

        {filteredLocal.length > 0 && (
          <BranchSection
            label="本地"
            count={filteredLocal.length}
            open={query ? true : localOpen}
            onOpenChange={setLocalOpen}
          >
            <BranchTreeNodes
              nodes={localTree}
              depth={0}
              selectedRef={selectedRef}
              isFolderExpanded={isFolderExpanded}
              onToggleFolder={toggleFolder}
              onSelectRef={onSelectRef}
              onSwitchBranch={onSwitchBranch}
              switching={switching}
            />
          </BranchSection>
        )}

        {filteredRemote.length > 0 && (
          <BranchSection
            label="远程"
            count={filteredRemote.length}
            open={query ? true : remoteOpen}
            onOpenChange={setRemoteOpen}
          >
            <BranchTreeNodes
              nodes={remoteTree}
              depth={0}
              selectedRef={selectedRef}
              isFolderExpanded={isFolderExpanded}
              onToggleFolder={toggleFolder}
              onSelectRef={onSelectRef}
              onSwitchBranch={onSwitchBranch}
              switching={switching}
            />
          </BranchSection>
        )}

        {filteredTags.length > 0 && (
          <BranchSection
            label="标签"
            count={filteredTags.length}
            open={query ? true : tagsOpen}
            onOpenChange={setTagsOpen}
          >
            <ul aria-label="标签" className="flex flex-col">
              {filteredTags.map((tag) => {
                const selected = selectedRef === tag.fullRef;
                return (
                  <li key={tag.fullRef}>
                    <ContextMenu>
                      <ContextMenuTrigger asChild>
                        <button
                          type="button"
                          aria-current={selected ? "true" : undefined}
                          title={tag.name}
                          onClick={() => onSelectRef(tag.fullRef)}
                          className={cn(
                            "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-2 pl-4 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
                            selected && "bg-accent font-medium text-foreground",
                          )}
                        >
                          <Tag
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                        </button>
                      </ContextMenuTrigger>
                      <ContextMenuContent>
                        <ContextMenuItem onSelect={() => onSelectRef(tag.fullRef)}>
                          <Eye aria-hidden="true" />
                          仅查看此标签
                        </ContextMenuItem>
                        <ContextMenuItem onSelect={() => copyText(tag.name)}>
                          <Copy aria-hidden="true" />
                          复制标签名
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                  </li>
                );
              })}
            </ul>
          </BranchSection>
        )}
      </div>
    </nav>
  );
}

function BranchSection({
  label,
  count,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="mt-1 flex flex-col">
      <CollapsibleTrigger className="group/branch-sec flex h-7 w-full items-center gap-1 rounded-sm px-1.5 text-xs font-medium text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent">
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 shrink-0 transition-transform group-data-[state=open]/branch-sec:rotate-90"
        />
        <span className="truncate">{label}</span>
        <span className="ml-auto text-[11px] font-normal tabular-nums">{count}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function BranchTreeNodes({
  nodes,
  depth,
  selectedRef,
  isFolderExpanded,
  onToggleFolder,
  onSelectRef,
  onSwitchBranch,
  switching,
}: {
  nodes: readonly BranchTreeNode[];
  depth: number;
  selectedRef: string;
  isFolderExpanded: (id: string) => boolean;
  onToggleFolder: (id: string) => void;
  onSelectRef: (ref: string) => void;
  onSwitchBranch?: (refEntry: GitRefEntry) => void;
  switching: boolean;
}) {
  return (
    <ul className="flex flex-col">
      {nodes.map((node) => {
        const paddingLeft = `calc(var(--spacing) * ${depth * 3 + 2})`;
        if (node.type === "folder") {
          const expanded = isFolderExpanded(node.id);
          return (
            <li key={node.id}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => onToggleFolder(node.id)}
                style={{ paddingLeft }}
                className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-2 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent"
              >
                <ChevronRight
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0 text-muted-foreground transition-transform",
                    expanded && "rotate-90",
                  )}
                />
                {expanded ? (
                  <FolderOpen
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                ) : (
                  <Folder aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate">{node.name}</span>
              </button>
              {expanded && (
                <BranchTreeNodes
                  nodes={node.children}
                  depth={depth + 1}
                  selectedRef={selectedRef}
                  isFolderExpanded={isFolderExpanded}
                  onToggleFolder={onToggleFolder}
                  onSelectRef={onSelectRef}
                  onSwitchBranch={onSwitchBranch}
                  switching={switching}
                />
              )}
            </li>
          );
        }

        const { refEntry } = node;
        const selected = selectedRef === refEntry.fullRef;
        const isCurrent = Boolean(refEntry.current);
        const leafPad = `calc(var(--spacing) * ${depth * 3 + 4})`;
        return (
          <li key={node.id}>
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  title={
                    refEntry.upstream ? `${refEntry.name} → ${refEntry.upstream}` : refEntry.name
                  }
                  onClick={() => onSelectRef(refEntry.fullRef)}
                  style={{ paddingLeft: leafPad }}
                  className={cn(
                    "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-2 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
                    selected && "bg-accent",
                    isCurrent && "font-medium text-foreground",
                  )}
                >
                  {refEntry.kind === "remote" ? (
                    <Globe aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <GitBranch
                      aria-hidden="true"
                      className={cn(
                        "size-3.5 shrink-0",
                        isCurrent ? "text-green-600 dark:text-green-400" : "text-muted-foreground",
                      )}
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate">{node.name}</span>
                  {isCurrent && (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-green-600 dark:bg-green-400"
                      title="当前检出分支"
                    />
                  )}
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onSelect={() => onSelectRef(refEntry.fullRef)}>
                  <Eye aria-hidden="true" />
                  仅查看此分支
                </ContextMenuItem>
                {onSwitchBranch && !isCurrent && (
                  <ContextMenuItem disabled={switching} onSelect={() => onSwitchBranch(refEntry)}>
                    <GitBranch aria-hidden="true" />
                    {refEntry.kind === "remote" ? "检出并跟踪到本地" : "切换到此分支"}
                  </ContextMenuItem>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => copyText(refEntry.name)}>
                  <Copy aria-hidden="true" />
                  复制分支名
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </li>
        );
      })}
    </ul>
  );
}
