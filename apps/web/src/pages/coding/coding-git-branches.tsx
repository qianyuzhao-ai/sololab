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
import { useT } from "../../lib/i18n/index.ts";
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
  const { t } = useT();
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
      ? t("git.detachedShort", { sha: overview.headShort })
      : t("git.currentBranchFallback");

  const hasAnyMatches =
    filteredLocal.length > 0 ||
    filteredRemote.length > 0 ||
    filteredTags.length > 0 ||
    filteredStashes.length > 0;

  return (
    <nav
      aria-label={t("git.branches.navAria")}
      className={cn("flex h-full min-h-0 flex-col bg-background", className)}
    >
      <div className="shrink-0 p-2">
        <InputGroup className="h-7 rounded-md border-border/75 bg-surface-elevated/55">
          <InputGroupAddon>
            <Search aria-hidden="true" className="size-3.5" />
          </InputGroupAddon>
          <InputGroupInput
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setFilter("");
            }}
            placeholder={t("git.branches.filterPlaceholder")}
            aria-label={t("git.branches.filterAria")}
            className="text-xs"
          />
          {filter && (
            <InputGroupAddon align="inline-end">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("git.branches.clearFilter")}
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
                "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-xs transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent",
                selectedRef === "all" &&
                  "bg-muted/85 font-medium text-foreground dark:bg-surface-elevated",
              )}
            >
              <Layers aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{t("git.branches.all")}</span>
            </button>
            <button
              type="button"
              aria-current={selectedRef === "HEAD" ? "true" : undefined}
              onClick={() => onSelectRef("HEAD")}
              title={`HEAD (${headSummary})`}
              className={cn(
                "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-xs transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent",
                selectedRef === "HEAD" &&
                  "bg-muted/85 font-medium text-foreground dark:bg-surface-elevated",
              )}
            >
              <GitBranch aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="shrink-0 font-medium">HEAD</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">({headSummary})</span>
            </button>
          </div>
        )}

        {query && !hasAnyMatches && (
          <p className="px-2 py-3 text-xs text-muted-foreground">{t("git.branches.noMatches")}</p>
        )}

        {filteredLocal.length > 0 && (
          <BranchSection
            label={t("git.branches.local")}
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
                  aria-label={t("git.toolbar.newBranch")}
                  title={t("git.toolbar.newBranch")}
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
            label={t("git.branches.remote")}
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
            label={t("git.branches.tags")}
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
                  aria-label={t("git.branches.newTag")}
                  title={t("git.branches.newTag")}
                  onClick={actions.onCreateTag}
                  className="size-5"
                >
                  <Plus aria-hidden="true" />
                </Button>
              ) : undefined
            }
          >
            {filteredTags.length === 0 ? (
              <p className="py-1 pr-2 pl-6 text-[11px] text-muted-foreground">
                {t("git.branches.noTags")}
              </p>
            ) : (
              <ul aria-label={t("git.branches.tags")} className="flex flex-col">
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
                            {t("git.branches.viewTagOnly")}
                          </ContextMenuItem>
                          {actions.onCreateBranchFromTag && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onCreateBranchFromTag?.(tag)}
                            >
                              <GitBranch aria-hidden="true" />
                              {t("git.branches.newBranchFromTag")}
                            </ContextMenuItem>
                          )}
                          {actions.onPushTag && hasRemotes && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onPushTag?.(tag)}
                            >
                              <Upload aria-hidden="true" />
                              {t("git.branches.pushTag")}
                            </ContextMenuItem>
                          )}
                          {actions.onDeleteTag && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onDeleteTag?.(tag)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 aria-hidden="true" />
                              {t("git.branches.deleteTag")}
                            </ContextMenuItem>
                          )}
                          <ContextMenuSeparator />
                          <ContextMenuItem onSelect={() => copyText(tag.name)}>
                            <Copy aria-hidden="true" />
                            {t("git.branches.copyTagName")}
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
            label={t("git.branches.stashes")}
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
                  aria-label={t("git.branches.stashChangesAria")}
                  title={t("git.branches.stashChangesTitle")}
                  onClick={actions.onSaveStash}
                  className="size-5"
                >
                  <Plus aria-hidden="true" />
                </Button>
              ) : undefined
            }
          >
            {filteredStashes.length === 0 ? (
              <p className="py-1 pr-2 pl-6 text-[11px] text-muted-foreground">
                {t("git.branches.noStashes")}
              </p>
            ) : (
              <ul aria-label={t("git.branches.stashListAria")} className="flex flex-col">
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
                              {t("git.branches.viewStash")}
                            </ContextMenuItem>
                          )}
                          {actions.onApplyStash && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onApplyStash?.(stash)}
                            >
                              <ArchiveRestore aria-hidden="true" />
                              {t("git.branches.applyStash")}
                            </ContextMenuItem>
                          )}
                          {actions.onPopStash && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onPopStash?.(stash)}
                            >
                              <ArchiveRestore aria-hidden="true" />
                              {t("git.branches.popStash")}
                            </ContextMenuItem>
                          )}
                          {actions.onBranchFromStash && (
                            <ContextMenuItem
                              disabled={isBusy}
                              onSelect={() => actions.onBranchFromStash?.(stash)}
                            >
                              <GitBranch aria-hidden="true" />
                              {t("git.branches.branchFromStash")}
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
                                {t("git.branches.dropStash")}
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
  const { t } = useT();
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
                      title={t("git.branches.aheadShort", { count: ahead })}
                    >
                      ↑{ahead}
                    </span>
                  )}
                  {isLocal && behind > 0 && (
                    <span
                      className="shrink-0 text-[10px] text-amber-600 tabular-nums dark:text-amber-400"
                      title={t("git.branches.behindShort", { count: behind })}
                    >
                      ↓{behind}
                    </span>
                  )}
                  {isLocal && refEntry.upstreamGone && (
                    <span
                      className="shrink-0 text-[10px] text-muted-foreground"
                      title={t("git.branches.upstreamDeletedTitle")}
                    >
                      {t("git.branches.upstreamDeletedShort")}
                    </span>
                  )}
                  {isCurrent && (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-green-600 dark:bg-green-400"
                      title={t("git.branches.currentBranchTitle")}
                    />
                  )}
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onSelect={() => onSelectRef(refEntry.fullRef)}>
                  <Eye aria-hidden="true" />
                  {t("git.branches.viewBranchOnly")}
                </ContextMenuItem>
                {onSwitchBranch && !isCurrent && (
                  <ContextMenuItem
                    disabled={switching || Boolean(refEntry.checkedOutElsewhere)}
                    onSelect={() => onSwitchBranch(refEntry)}
                  >
                    <GitBranch aria-hidden="true" />
                    {isRemote
                      ? t("git.branches.checkoutTrackRemote")
                      : t("git.branches.switchToBranch")}
                  </ContextMenuItem>
                )}

                {isLocal && actions.onUpdateBranch && hasRemotes && !isUnborn && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onUpdateBranch?.(refEntry)}
                  >
                    <ArrowDownToLine aria-hidden="true" />
                    {t("git.branches.updateBranch")}
                  </ContextMenuItem>
                )}
                {isLocal && actions.onPushBranch && hasRemotes && !isUnborn && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onPushBranch?.(refEntry)}
                  >
                    <ArrowUpFromLine aria-hidden="true" />
                    {t("git.branches.pushToRemote")}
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
                      {t("git.branches.newBranchFromBranch")}
                    </ContextMenuItem>
                  </>
                )}

                {!isCurrent && !isUnborn && actions.onMergeBranch && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onMergeBranch?.(refEntry)}
                  >
                    <GitMerge aria-hidden="true" />
                    {t("git.branches.mergeIntoCurrent")}
                  </ContextMenuItem>
                )}
                {!isCurrent && !isUnborn && !isDetached && actions.onRebaseBranch && (
                  <ContextMenuItem
                    disabled={switching}
                    onSelect={() => actions.onRebaseBranch?.(refEntry)}
                  >
                    <GitBranch aria-hidden="true" />
                    {t("git.branches.rebaseCurrentOnto")}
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
                        {t("git.branches.renameBranch")}
                      </ContextMenuItem>
                    )}
                    {actions.onDeleteBranch && (
                      <ContextMenuItem
                        disabled={switching || isCurrent || Boolean(refEntry.checkedOutElsewhere)}
                        onSelect={() => actions.onDeleteBranch?.(refEntry)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 aria-hidden="true" />
                        {t("git.branches.deleteBranch")}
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
                      {t("git.branches.deleteRemoteBranch")}
                    </ContextMenuItem>
                  </>
                )}

                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => copyText(refEntry.name)}>
                  <Copy aria-hidden="true" />
                  {t("git.branches.copyBranchName")}
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </li>
        );
      })}
    </ul>
  );
}
