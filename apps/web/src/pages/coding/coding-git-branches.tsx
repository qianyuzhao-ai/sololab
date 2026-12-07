import type { GitRefEntry, GitRepoOverview, GitStashEntry } from "@sololab/desktop/api";
import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronRight,
  Copy,
  Eye,
  Folder,
  FolderOpen,
  GitBranch,
  GitMerge,
  Globe,
  Layers,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  Upload,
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

export type GitBranchNavigationActions = {
  busy?: boolean;
  onCreateBranch?: (fromRef?: GitRefEntry) => void;
  onUpdateBranch?: (refEntry: GitRefEntry) => void;
  onPushBranch?: (refEntry: GitRefEntry) => void;
  onRenameBranch?: (refEntry: GitRefEntry) => void;
  onDeleteBranch?: (refEntry: GitRefEntry) => void;
  onMergeBranch?: (refEntry: GitRefEntry) => void;
  onRebaseBranch?: (refEntry: GitRefEntry) => void;
  onCreateTag?: () => void;
  onCreateBranchFromTag?: (tag: GitRefEntry) => void;
  onPushTag?: (tag: GitRefEntry) => void;
  onDeleteTag?: (tag: GitRefEntry) => void;
  onSaveStash?: () => void;
  onSelectStash?: (stash: GitStashEntry) => void;
  onApplyStash?: (stash: GitStashEntry) => void;
  onPopStash?: (stash: GitStashEntry) => void;
  onBranchFromStash?: (stash: GitStashEntry) => void;
  onDropStash?: (stash: GitStashEntry) => void;
};

/** 左侧分支、标签与储藏导航栏：按本地、远程、标签、储藏分组，支持筛选提交树与完整右键管理。 */
export function CodingGitBranches({
  overview,
  selectedRef,
  selectedSha,
  onSelectRef,
  onSwitchBranch,
  switching = false,
  actions = {},
  className,
}: {
  overview?: GitRepoOverview;
  selectedRef: string;
  selectedSha?: string | null;
  onSelectRef: (ref: string) => void;
  onSwitchBranch?: (refEntry: GitRefEntry) => void;
  switching?: boolean;
  actions?: GitBranchNavigationActions;
  className?: string;
}) {
  const [filter, setFilter] = useState("");
  const [localOpen, setLocalOpen] = useState(true);
  const [remoteOpen, setRemoteOpen] = useState(true);
  const [tagsOpen, setTagsOpen] = useState(true);
  const [stashesOpen, setStashesOpen] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const autoExpandedRef = useRef(new Set<string>());

  const query = filter.trim().toLowerCase();
  const isBusy = switching || Boolean(actions.busy);
  const hasRemotes = (overview?.remotes?.length ?? 0) > 0;
  const isUnborn = Boolean(overview?.unborn);
  const isDetached = Boolean(overview?.detached);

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

  const filteredStashes = useMemo(() => {
    const items = overview?.stashes ?? [];
    if (!query) return items;
    return items.filter(
      (entry) =>
        entry.message.toLowerCase().includes(query) || entry.ref.toLowerCase().includes(query),
    );
  }, [overview?.stashes, query]);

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
    filteredLocal.length > 0 ||
    filteredRemote.length > 0 ||
    filteredTags.length > 0 ||
    filteredStashes.length > 0;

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
            headerAction={
              actions.onCreateBranch ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={isBusy}
                  aria-label="新建分支"
                  title="新建分支"
                  onClick={() => actions.onCreateBranch?.()}
                  className="size-5"
                >
                  <Plus aria-hidden="true" />
                </Button>
              ) : undefined
            }
          >
            <BranchTreeNodes
              nodes={localTree}
              depth={0}
              selectedRef={selectedRef}
              isFolderExpanded={isFolderExpanded}
              onToggleFolder={toggleFolder}
              onSelectRef={onSelectRef}
              onSwitchBranch={onSwitchBranch}
              switching={isBusy}
              hasRemotes={hasRemotes}
              isUnborn={isUnborn}
              isDetached={isDetached}
              actions={actions}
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
              switching={isBusy}
              hasRemotes={hasRemotes}
              isUnborn={isUnborn}
              isDetached={isDetached}
              actions={actions}
            />
          </BranchSection>
        )}

        {(filteredTags.length > 0 || (!query && !isUnborn && Boolean(actions.onCreateTag))) && (
          <BranchSection
            label="标签"
            count={filteredTags.length}
            open={query ? true : tagsOpen}
            onOpenChange={setTagsOpen}
            headerAction={
              actions.onCreateTag && !isUnborn ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={isBusy}
                  aria-label="新建标签"
                  title="新建标签"
                  onClick={actions.onCreateTag}
                  className="size-5"
                >
                  <Plus aria-hidden="true" />
                </Button>
              ) : undefined
            }
          >
            {filteredTags.length === 0 ? (
              <p className="py-1 pr-2 pl-6 text-[11px] text-muted-foreground">暂无标签</p>
            ) : (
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
                              "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-2 pl-6 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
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
                          {actions.onCreateBranchFromTag && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onCreateBranchFromTag?.(tag)}
                            >
                              <GitBranch aria-hidden="true" />
                              基于此标签新建分支…
                            </ContextMenuItem>
                          )}
                          {actions.onPushTag && hasRemotes && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onPushTag?.(tag)}
                            >
                              <Upload aria-hidden="true" />
                              推送标签到远端
                            </ContextMenuItem>
                          )}
                          {actions.onDeleteTag && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onDeleteTag?.(tag)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 aria-hidden="true" />
                              删除标签…
                            </ContextMenuItem>
                          )}
                          <ContextMenuSeparator />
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
            )}
          </BranchSection>
        )}

        {(filteredStashes.length > 0 || (!query && !isUnborn && Boolean(actions.onSaveStash))) && (
          <BranchSection
            label="储藏"
            count={filteredStashes.length}
            open={query ? true : stashesOpen}
            onOpenChange={setStashesOpen}
            headerAction={
              actions.onSaveStash && !isUnborn ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={isBusy || (overview?.uncommittedCount ?? 0) === 0}
                  aria-label="储藏工作区改动"
                  title="储藏当前工作区改动"
                  onClick={actions.onSaveStash}
                  className="size-5"
                >
                  <Plus aria-hidden="true" />
                </Button>
              ) : undefined
            }
          >
            {filteredStashes.length === 0 ? (
              <p className="py-1 pr-2 pl-6 text-[11px] text-muted-foreground">暂无储藏记录</p>
            ) : (
              <ul aria-label="储藏列表" className="flex flex-col">
                {filteredStashes.map((stash) => {
                  const selected = selectedSha === stash.sha;
                  return (
                    <li key={stash.ref}>
                      <ContextMenu>
                        <ContextMenuTrigger asChild>
                          <button
                            type="button"
                            aria-current={selected ? "true" : undefined}
                            title={`${stash.ref} · ${stash.message}`}
                            onClick={() => actions.onSelectStash?.(stash)}
                            className={cn(
                              "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-2 pl-6 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
                              selected && "bg-accent font-medium text-foreground",
                            )}
                          >
                            <Archive
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-muted-foreground"
                            />
                            <span className="min-w-0 flex-1 truncate">{stash.message}</span>
                          </button>
                        </ContextMenuTrigger>
                        <ContextMenuContent>
                          {actions.onSelectStash && (
                            <ContextMenuItem onSelect={() => actions.onSelectStash?.(stash)}>
                              <Eye aria-hidden="true" />
                              查看储藏改动
                            </ContextMenuItem>
                          )}
                          {actions.onApplyStash && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onApplyStash?.(stash)}
                            >
                              <ArchiveRestore aria-hidden="true" />
                              应用储藏（保留记录）
                            </ContextMenuItem>
                          )}
                          {actions.onPopStash && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onPopStash?.(stash)}
                            >
                              <ArchiveRestore aria-hidden="true" />
                              弹出储藏（应用并移除）
                            </ContextMenuItem>
                          )}
                          {actions.onBranchFromStash && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onBranchFromStash?.(stash)}
                            >
                              <GitBranch aria-hidden="true" />
                              基于此储藏创建分支…
                            </ContextMenuItem>
                          )}
                          {actions.onDropStash && (
                            <>
                              <ContextMenuSeparator />
                              <ContextMenuItem
                                disabled={isBusy}
                                onSelect={() => actions.onDropStash?.(stash)}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 aria-hidden="true" />
                                删除储藏…
                              </ContextMenuItem>
                            </>
                          )}
                        </ContextMenuContent>
                      </ContextMenu>
                    </li>
                  );
                })}
              </ul>
            )}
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
  headerAction,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="mt-1.5 flex flex-col">
      <div className="flex h-7 items-center pr-1">
        <CollapsibleTrigger className="group/branch-sec flex h-7 min-w-0 flex-1 items-center gap-1 rounded-sm px-1.5 text-xs font-medium text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent">
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 transition-transform group-data-[state=open]/branch-sec:rotate-90"
          />
          <span className="truncate">{label}</span>
          <span className="ml-auto text-[11px] font-normal tabular-nums">{count}</span>
        </CollapsibleTrigger>
        {headerAction && <div className="ml-0.5 shrink-0">{headerAction}</div>}
      </div>
      {/* 分组展开后在折叠箭头中心（13px）画一条细竖线，明确标示归属范围 */}
      <CollapsibleContent className="relative flex flex-col before:pointer-events-none before:absolute before:top-0.5 before:bottom-1 before:left-[13px] before:w-px before:bg-border/60">
        {children}
      </CollapsibleContent>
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
  hasRemotes,
  isUnborn,
  isDetached,
  actions,
}: {
  nodes: readonly BranchTreeNode[];
  depth: number;
  selectedRef: string;
  isFolderExpanded: (id: string) => boolean;
  onToggleFolder: (id: string) => void;
  onSelectRef: (ref: string) => void;
  onSwitchBranch?: (refEntry: GitRefEntry) => void;
  switching: boolean;
  hasRemotes: boolean;
  isUnborn: boolean;
  isDetached: boolean;
  actions: GitBranchNavigationActions;
}) {
  // 同层有目录或已在子目录内时，叶子节点留出折叠箭头槽位，让同级图标垂直对齐、父子每层稳定缩进 16px。
  const hasSiblingFolders = nodes.some((node) => node.type === "folder");
  const alignLeafWithFolder = depth > 0 || hasSiblingFolders;
  const rowPaddingLeft = `calc(var(--spacing) * ${depth * 4 + 5})`;
  const flatLeafPaddingLeft = "calc(var(--spacing) * 6)";

  return (
    <ul className="flex flex-col">
      {nodes.map((node) => {
        if (node.type === "folder") {
          const expanded = isFolderExpanded(node.id);
          // 竖向引导线对准当前目录折叠箭头的中心（paddingLeft + 7px）。
          const guideLeft = `calc(var(--spacing) * ${depth * 4 + 5} + 7px)`;
          return (
            <li key={node.id}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => onToggleFolder(node.id)}
                style={{ paddingLeft: rowPaddingLeft }}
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
                <div className="relative">
                  <span
                    aria-hidden="true"
                    style={{ left: guideLeft }}
                    className="pointer-events-none absolute top-0.5 bottom-1 w-px bg-border/60"
                  />
                  <BranchTreeNodes
                    nodes={node.children}
                    depth={depth + 1}
                    selectedRef={selectedRef}
                    isFolderExpanded={isFolderExpanded}
                    onToggleFolder={onToggleFolder}
                    onSelectRef={onSelectRef}
                    onSwitchBranch={onSwitchBranch}
                    switching={switching}
                    hasRemotes={hasRemotes}
                    isUnborn={isUnborn}
                    isDetached={isDetached}
                    actions={actions}
                  />
                </div>
              )}
            </li>
          );
        }

        const { refEntry } = node;
        const selected = selectedRef === refEntry.fullRef;
        const isCurrent = Boolean(refEntry.current);
        const isLocal = refEntry.kind === "local";
        const isRemote = refEntry.kind === "remote";
        const ahead = refEntry.ahead ?? 0;
        const behind = refEntry.behind ?? 0;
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
                  style={{
                    paddingLeft: alignLeafWithFolder ? rowPaddingLeft : flatLeafPaddingLeft,
                  }}
                  className={cn(
                    "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm pr-2 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent",
                    selected && "bg-accent",
                    isCurrent && "font-medium text-foreground",
                  )}
                >
                  {alignLeafWithFolder && <span aria-hidden="true" className="size-3.5 shrink-0" />}
                  {isRemote ? (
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
                  {isLocal && ahead > 0 && (
                    <span
                      className="shrink-0 text-[10px] text-sky-600 tabular-nums dark:text-sky-400"
                      title={`领先远端 ${ahead}`}
                    >
                      ↑{ahead}
                    </span>
                  )}
                  {isLocal && behind > 0 && (
                    <span
                      className="shrink-0 text-[10px] text-amber-600 tabular-nums dark:text-amber-400"
                      title={`落后远端 ${behind}`}
                    >
                      ↓{behind}
                    </span>
                  )}
                  {isLocal && refEntry.upstreamGone && (
                    <span
                      className="shrink-0 text-[10px] text-muted-foreground"
                      title="上游分支已删除"
                    >
                      已删
                    </span>
                  )}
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
                  <ContextMenuItem
                    disabled={switching || Boolean(refEntry.checkedOutElsewhere)}
                    onSelect={() => onSwitchBranch(refEntry)}
                  >
                    <GitBranch aria-hidden="true" />
                    {isRemote ? "检出并跟踪到本地" : "切换到此分支"}
                  </ContextMenuItem>
                )}

                {isLocal && actions.onUpdateBranch && hasRemotes && !isUnborn && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onUpdateBranch?.(refEntry)}
                  >
                    <ArrowDownToLine aria-hidden="true" />
                    更新此分支
                  </ContextMenuItem>
                )}
                {isLocal && actions.onPushBranch && hasRemotes && !isUnborn && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onPushBranch?.(refEntry)}
                  >
                    <ArrowUpFromLine aria-hidden="true" />
                    推送到远端
                  </ContextMenuItem>
                )}

                {actions.onCreateBranch && !isUnborn && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      disabled={switching}
                      onSelect={() => actions.onCreateBranch?.(refEntry)}
                    >
                      <Plus aria-hidden="true" />
                      基于此分支新建分支…
                    </ContextMenuItem>
                  </>
                )}

                {!isCurrent && !isUnborn && actions.onMergeBranch && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onMergeBranch?.(refEntry)}
                  >
                    <GitMerge aria-hidden="true" />
                    合并到当前分支…
                  </ContextMenuItem>
                )}
                {!isCurrent && !isUnborn && !isDetached && actions.onRebaseBranch && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onRebaseBranch?.(refEntry)}
                  >
                    <GitBranch aria-hidden="true" />
                    将当前分支变基到此…
                  </ContextMenuItem>
                )}

                {isLocal && (actions.onRenameBranch || actions.onDeleteBranch) && (
                  <>
                    <ContextMenuSeparator />
                    {actions.onRenameBranch && (
                      <ContextMenuItem
                        disabled={switching || isUnborn}
                        onSelect={() => actions.onRenameBranch?.(refEntry)}
                      >
                        <Pencil aria-hidden="true" />
                        重命名分支…
                      </ContextMenuItem>
                    )}
                    {actions.onDeleteBranch && (
                      <ContextMenuItem
                        disabled={switching || isCurrent || Boolean(refEntry.checkedOutElsewhere)}
                        onSelect={() => actions.onDeleteBranch?.(refEntry)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 aria-hidden="true" />
                        删除分支…
                      </ContextMenuItem>
                    )}
                  </>
                )}

                {isRemote && actions.onDeleteBranch && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      disabled={switching}
                      onSelect={() => actions.onDeleteBranch?.(refEntry)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 aria-hidden="true" />
                      删除远端分支…
                    </ContextMenuItem>
                  </>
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
