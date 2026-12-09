import type { GitLogCommit, GitRepoOverview } from "@sololab/desktop/api";
import {
  Archive,
  Copy,
  GitBranch,
  GitCommitHorizontal,
  History,
  LoaderCircle,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Undo2,
  X,
} from "lucide-react";
import { type KeyboardEvent, useMemo, useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import {
  buildCommitRefBadges,
  type CommitGraphRow,
  type CommitRefBadge,
  computeCommitGraph,
  formatCommitDateTime,
  formatCommitTime,
  UNCOMMITTED_COMMIT_SHA,
} from "../../lib/coding/git-graph.ts";
import { useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";

const ROW_HEIGHT = 32;
const MID_Y = ROW_HEIGHT / 2;
const LANE_WIDTH = 14;
const OFFSET_X = 11;

const LANE_STROKES = [
  "stroke-violet-600 dark:stroke-violet-400",
  "stroke-sky-600 dark:stroke-sky-400",
  "stroke-emerald-600 dark:stroke-emerald-400",
  "stroke-amber-600 dark:stroke-amber-400",
  "stroke-rose-600 dark:stroke-rose-400",
  "stroke-cyan-600 dark:stroke-cyan-400",
  "stroke-orange-600 dark:stroke-orange-400",
  "stroke-indigo-600 dark:stroke-indigo-400",
] as const;

const LANE_FILLS = [
  "fill-violet-600 dark:fill-violet-400",
  "fill-sky-600 dark:fill-sky-400",
  "fill-emerald-600 dark:fill-emerald-400",
  "fill-amber-600 dark:fill-amber-400",
  "fill-rose-600 dark:fill-rose-400",
  "fill-cyan-600 dark:fill-cyan-400",
  "fill-orange-600 dark:fill-orange-400",
  "fill-indigo-600 dark:fill-indigo-400",
] as const;

function laneX(col: number): number {
  return OFFSET_X + col * LANE_WIDTH;
}

function topEdgePath(fromCol: number, toCol: number): string {
  const x1 = laneX(fromCol);
  const x2 = laneX(toCol);
  if (fromCol === toCol) {
    return `M ${x1} 0 L ${x1} ${MID_Y}`;
  }
  return `M ${x1} 0 C ${x1} ${MID_Y * 0.55}, ${x2} ${MID_Y * 0.45}, ${x2} ${MID_Y}`;
}

function bottomEdgePath(fromCol: number, toCol: number): string {
  const x1 = laneX(fromCol);
  const x2 = laneX(toCol);
  if (fromCol === toCol) {
    return `M ${x1} ${MID_Y} L ${x1} ${ROW_HEIGHT}`;
  }
  return `M ${x1} ${MID_Y} C ${x1} ${MID_Y + MID_Y * 0.55}, ${x2} ${MID_Y + MID_Y * 0.45}, ${x2} ${ROW_HEIGHT}`;
}

function copyText(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

function refFilterLabel(selectedRef: string, overview?: GitRepoOverview): string | undefined {
  if (!selectedRef || selectedRef === "all") return undefined;
  if (selectedRef === "HEAD") {
    return overview?.currentBranch ? `HEAD (${overview.currentBranch})` : "HEAD";
  }
  if (selectedRef.startsWith("refs/heads/")) return selectedRef.slice("refs/heads/".length);
  if (selectedRef.startsWith("refs/remotes/")) return selectedRef.slice("refs/remotes/".length);
  if (selectedRef.startsWith("refs/tags/")) return selectedRef.slice("refs/tags/".length);
  return selectedRef;
}

export type GitGraphActions = {
  busy?: boolean;
  onCreateBranchFromCommit?: (commit: GitLogCommit) => void;
  onCreateTagFromCommit?: (commit: GitLogCommit) => void;
  onCheckoutCommit?: (commit: GitLogCommit) => void;
  onCherryPickCommit?: (commit: GitLogCommit) => void;
  onRevertCommit?: (commit: GitLogCommit) => void;
  onResetCommit?: (commit: GitLogCommit) => void;
  onStageAll?: () => void;
  onSaveStash?: () => void;
  onDiscardAll?: () => void;
};

/** 中间提交记录树：搜索/筛选工具条、彩色 DAG 拓扑图、分支标签徽章、作者与时间及右键提交操作。 */
export function CodingGitGraph({
  overview,
  commits,
  hasMore,
  loading,
  loadingMore,
  error,
  selectedSha,
  selectedRef,
  search,
  onSearchChange,
  onClearRefFilter,
  onSelectCommit,
  onLoadMore,
  actions = {},
  showBranchToggle = false,
  branchDrawerOpen = false,
  onToggleBranchDrawer,
  className,
}: {
  overview?: GitRepoOverview;
  commits: readonly GitLogCommit[];
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error?: string;
  selectedSha: string | null;
  selectedRef: string;
  search: string;
  onSearchChange: (value: string) => void;
  onClearRefFilter: () => void;
  onSelectCommit: (sha: string) => void;
  onLoadMore: () => void;
  actions?: GitGraphActions;
  showBranchToggle?: boolean;
  branchDrawerOpen?: boolean;
  onToggleBranchDrawer?: () => void;
  className?: string;
}) {
  const { t } = useT();
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const trimmedSearch = search.trim();
  const isFilteredBySearch = Boolean(trimmedSearch);

  const currentBranchFullRef = overview?.currentBranch
    ? `refs/heads/${overview.currentBranch}`
    : "";
  const showUncommittedNode = Boolean(
    overview &&
      overview.uncommittedCount > 0 &&
      !isFilteredBySearch &&
      (selectedRef === "all" ||
        selectedRef === "HEAD" ||
        (currentBranchFullRef && selectedRef === currentBranchFullRef)),
  );

  const displayItems = useMemo<GitLogCommit[]>(() => {
    if (!showUncommittedNode || !overview) return [...commits];
    const synthetic: GitLogCommit = {
      sha: UNCOMMITTED_COMMIT_SHA,
      shortSha: "",
      parents: overview.headSha ? [overview.headSha] : [],
      subject: t("git.graph.uncommittedSubject", { count: overview.uncommittedCount }),
      authorName: t("git.graph.workingTreeAuthor"),
      authorEmail: "",
      timestamp: 0,
    };
    return [synthetic, ...commits];
  }, [commits, overview, showUncommittedNode, t]);

  const { rows: graphRows, maxLanes } = useMemo(
    () => computeCommitGraph(displayItems, { filtered: isFilteredBySearch }),
    [displayItems, isFilteredBySearch],
  );

  const badgesBySha = useMemo(() => buildCommitRefBadges(overview), [overview]);

  const activeFilterBadge = refFilterLabel(selectedRef, overview);
  const sharedSvgWidth = Math.max(24, Math.min(maxLanes, 10) * LANE_WIDTH + 8);

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!displayItems.length) return;
    event.preventDefault();
    const currentIndex = displayItems.findIndex((item) => item.sha === selectedSha);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex < 0 ? 0 : Math.max(0, Math.min(displayItems.length - 1, currentIndex + delta));
    const nextCommit = displayItems[nextIndex];
    if (!nextCommit) return;
    onSelectCommit(nextCommit.sha);
    const button = rowRefs.current.get(nextCommit.sha);
    button?.focus();
    button?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <section
      aria-label={t("git.graph.aria")}
      className={cn("@container flex h-full min-h-0 flex-col bg-background", className)}
    >
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-2 py-1.5">
        {showBranchToggle && onToggleBranchDrawer && (
          <Button
            type="button"
            size="sm"
            variant={branchDrawerOpen ? "secondary" : "outline"}
            onClick={onToggleBranchDrawer}
            aria-label={t("git.graph.toggleBranchesAria")}
            aria-pressed={branchDrawerOpen}
            className="h-7 shrink-0 gap-1 rounded-md border-border/75 bg-surface-elevated/55 px-2 text-xs hover:bg-surface-elevated"
          >
            <GitBranch aria-hidden="true" className="size-3.5" />
            <span className="max-w-24 truncate">{activeFilterBadge ?? t("git.branches.all")}</span>
          </Button>
        )}
        <InputGroup className="h-7 min-w-0 flex-1 rounded-md border-border/75 bg-surface-elevated/55">
          <InputGroupAddon>
            <Search aria-hidden="true" className="size-3.5" />
          </InputGroupAddon>
          <InputGroupInput
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onSearchChange("");
            }}
            placeholder={t("git.graph.searchPlaceholder")}
            aria-label={t("git.graph.searchAria")}
            className="text-xs"
          />
          {search && (
            <InputGroupAddon align="inline-end">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("git.graph.clearSearchAria")}
                onClick={() => onSearchChange("")}
                className="size-5"
              >
                <X aria-hidden="true" className="size-3" />
              </Button>
            </InputGroupAddon>
          )}
        </InputGroup>
        {!showBranchToggle && activeFilterBadge && (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={onClearRefFilter}
            title={t("git.graph.clearFilterTitle", { ref: activeFilterBadge })}
            className="h-6 max-w-40 shrink-0 gap-1 rounded-md px-2 text-xs"
          >
            <GitBranch aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{activeFilterBadge}</span>
            <X aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
          </Button>
        )}
      </div>

      <div
        role="listbox"
        aria-label={t("git.graph.listAria")}
        tabIndex={0}
        onKeyDown={handleListKeyDown}
        className="min-h-0 flex-1 overflow-auto overscroll-contain outline-none"
      >
        {loading && displayItems.length === 0 ? (
          <p
            role="status"
            className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground"
          >
            <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
            {t("git.graph.loading")}
          </p>
        ) : error ? (
          <p role="alert" className="px-3 py-4 text-xs text-destructive">
            {error}
          </p>
        ) : displayItems.length === 0 ? (
          <p className="px-3 py-4 text-xs text-muted-foreground">
            {isFilteredBySearch
              ? t("git.graph.noMatches")
              : overview?.unborn
                ? t("git.graph.unbornEmpty")
                : t("git.graph.branchEmpty")}
          </p>
        ) : (
          <div className="flex flex-col gap-0.5 px-1.5 py-1">
            {displayItems.map((commit, index) => {
              const graphRow = graphRows[index];
              const isSynthetic = commit.sha === UNCOMMITTED_COMMIT_SHA;
              const isSelected = commit.sha === selectedSha;
              const isHead = Boolean(overview?.headSha && commit.sha === overview.headSha);
              const badges = isSynthetic ? [] : (badgesBySha.get(commit.sha) ?? []);
              const rowWidth = Math.max(
                sharedSvgWidth,
                (graphRow?.laneCount ?? 1) * LANE_WIDTH + 8,
              );

              const rowContent = (
                <button
                  ref={(node) => {
                    if (node) rowRefs.current.set(commit.sha, node);
                    else rowRefs.current.delete(commit.sha);
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => onSelectCommit(commit.sha)}
                  title={
                    isSynthetic
                      ? commit.subject
                      : `${commit.shortSha} · ${commit.subject}\n${commit.authorName} · ${formatCommitDateTime(commit.timestamp)}`
                  }
                  className={cn(
                    "flex h-8 w-full min-w-0 items-center gap-2 rounded-md pr-2.5 pl-1.5 text-left text-xs transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent",
                    isSelected && "bg-muted/85 text-foreground dark:bg-surface-elevated",
                  )}
                >
                  {graphRow && (
                    <CommitGraphCell
                      row={graphRow}
                      width={rowWidth}
                      isHead={isHead}
                      isSynthetic={isSynthetic}
                    />
                  )}
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate",
                      isSelected && "font-medium",
                      isSynthetic && "font-medium text-amber-600 dark:text-amber-400",
                    )}
                  >
                    {commit.subject}
                  </span>
                  {badges.length > 0 && <CommitBadges badges={badges} />}
                  {!isSynthetic && (
                    <span className="hidden w-20 shrink-0 truncate text-right text-[11px] text-muted-foreground @md:block">
                      {commit.authorName}
                    </span>
                  )}
                  <span
                    className="hidden w-20 shrink-0 truncate text-right text-[11px] text-muted-foreground tabular-nums @sm:block"
                    title={!isSynthetic ? formatCommitDateTime(commit.timestamp) : undefined}
                  >
                    {isSynthetic
                      ? t("git.graph.workingTreeAuthor")
                      : formatCommitTime(commit.timestamp)}
                  </span>
                </button>
              );

              if (isSynthetic) {
                const hasSyntheticMenu =
                  actions.onStageAll || actions.onSaveStash || actions.onDiscardAll;
                if (!hasSyntheticMenu) {
                  return <div key={commit.sha}>{rowContent}</div>;
                }
                return (
                  <ContextMenu key={commit.sha}>
                    <ContextMenuTrigger asChild>{rowContent}</ContextMenuTrigger>
                    <ContextMenuContent>
                      {actions.onStageAll && (
                        <ContextMenuItem disabled={actions.busy} onSelect={actions.onStageAll}>
                          <Plus aria-hidden="true" />
                          {t("git.graph.stageAll")}
                        </ContextMenuItem>
                      )}
                      {actions.onSaveStash && !overview?.unborn && (
                        <ContextMenuItem disabled={actions.busy} onSelect={actions.onSaveStash}>
                          <Archive aria-hidden="true" />
                          {t("git.graph.stashChanges")}
                        </ContextMenuItem>
                      )}
                      {actions.onDiscardAll && (
                        <>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            disabled={actions.busy}
                            onSelect={actions.onDiscardAll}
                            className="text-destructive focus:text-destructive"
                          >
                            <RotateCcw aria-hidden="true" />
                            {t("git.graph.discardAll")}
                          </ContextMenuItem>
                        </>
                      )}
                    </ContextMenuContent>
                  </ContextMenu>
                );
              }

              const hasCommitActions =
                actions.onCreateBranchFromCommit ||
                actions.onCreateTagFromCommit ||
                actions.onCheckoutCommit ||
                actions.onCherryPickCommit ||
                actions.onRevertCommit ||
                actions.onResetCommit;

              return (
                <ContextMenu key={commit.sha}>
                  <ContextMenuTrigger asChild>{rowContent}</ContextMenuTrigger>
                  <ContextMenuContent>
                    {actions.onCreateBranchFromCommit && (
                      <ContextMenuItem
                        disabled={actions.busy}
                        onSelect={() => actions.onCreateBranchFromCommit?.(commit)}
                      >
                        <GitBranch aria-hidden="true" />
                        {t("git.graph.newBranchFromCommit")}
                      </ContextMenuItem>
                    )}
                    {actions.onCreateTagFromCommit && (
                      <ContextMenuItem
                        disabled={actions.busy}
                        onSelect={() => actions.onCreateTagFromCommit?.(commit)}
                      >
                        <Tag aria-hidden="true" />
                        {t("git.graph.newTagFromCommit")}
                      </ContextMenuItem>
                    )}
                    {actions.onCheckoutCommit && (
                      <ContextMenuItem
                        disabled={actions.busy}
                        onSelect={() => actions.onCheckoutCommit?.(commit)}
                      >
                        <GitCommitHorizontal aria-hidden="true" />
                        {t("git.graph.checkoutCommit")}
                      </ContextMenuItem>
                    )}
                    {(actions.onCherryPickCommit ||
                      actions.onRevertCommit ||
                      actions.onResetCommit) && <ContextMenuSeparator />}
                    {actions.onCherryPickCommit && (
                      <ContextMenuItem
                        disabled={actions.busy}
                        onSelect={() => actions.onCherryPickCommit?.(commit)}
                      >
                        <GitBranch aria-hidden="true" />
                        {t("git.graph.cherryPickCommit")}
                      </ContextMenuItem>
                    )}
                    {actions.onRevertCommit && (
                      <ContextMenuItem
                        disabled={actions.busy}
                        onSelect={() => actions.onRevertCommit?.(commit)}
                      >
                        <Undo2 aria-hidden="true" />
                        {t("git.graph.revertCommit")}
                      </ContextMenuItem>
                    )}
                    {actions.onResetCommit && (
                      <ContextMenuItem
                        disabled={actions.busy}
                        onSelect={() => actions.onResetCommit?.(commit)}
                        className="text-destructive focus:text-destructive"
                      >
                        <History aria-hidden="true" />
                        {t("git.graph.resetToCommit")}
                      </ContextMenuItem>
                    )}
                    {hasCommitActions && <ContextMenuSeparator />}
                    <ContextMenuItem onSelect={() => copyText(commit.sha)}>
                      <Copy aria-hidden="true" />
                      {t("git.graph.copyFullHash", { shortSha: commit.shortSha })}
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => copyText(commit.shortSha)}>
                      <Copy aria-hidden="true" />
                      {t("git.graph.copyShortHash")}
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => copyText(commit.subject)}>
                      <Copy aria-hidden="true" />
                      {t("git.graph.copyMessage")}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })}
            {hasMore && (
              <div className="flex justify-center py-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                  className="h-7 text-xs text-muted-foreground"
                >
                  {loadingMore ? (
                    <>
                      <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                      {t("git.graph.loadingMore")}
                    </>
                  ) : (
                    t("git.graph.loadMore")
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function CommitGraphCell({
  row,
  width,
  isHead,
  isSynthetic,
}: {
  row: CommitGraphRow;
  width: number;
  isHead: boolean;
  isSynthetic: boolean;
}) {
  const cx = laneX(row.col);
  const strokeClass = LANE_STROKES[row.color % LANE_STROKES.length];
  const fillClass = LANE_FILLS[row.color % LANE_FILLS.length];

  return (
    <svg
      aria-hidden="true"
      width={width}
      height={ROW_HEIGHT}
      viewBox={`0 0 ${width} ${ROW_HEIGHT}`}
      className="shrink-0 overflow-visible"
    >
      {row.topSegments.map((edge, idx) => (
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: 单行边顺序随行数据固定。
          key={`t-${idx}`}
          d={topEdgePath(edge.fromCol, edge.toCol)}
          fill="none"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeDasharray={isSynthetic ? "3 2.5" : undefined}
          className={LANE_STROKES[edge.color % LANE_STROKES.length]}
        />
      ))}
      {row.bottomSegments.map((edge, idx) => (
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: 单行边顺序随行数据固定。
          key={`b-${idx}`}
          d={bottomEdgePath(edge.fromCol, edge.toCol)}
          fill="none"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeDasharray={isSynthetic ? "3 2.5" : undefined}
          className={LANE_STROKES[edge.color % LANE_STROKES.length]}
        />
      ))}
      {isSynthetic ? (
        <circle
          cx={cx}
          cy={MID_Y}
          r={4.5}
          strokeWidth={1.75}
          strokeDasharray="2.5 2"
          className="fill-background stroke-amber-600 dark:stroke-amber-400"
        />
      ) : isHead ? (
        <>
          <circle
            cx={cx}
            cy={MID_Y}
            r={5.5}
            strokeWidth={1.75}
            className={cn("fill-background", strokeClass)}
          />
          <circle cx={cx} cy={MID_Y} r={2.75} className={fillClass} />
        </>
      ) : row.isMerge ? (
        <circle
          cx={cx}
          cy={MID_Y}
          r={4}
          strokeWidth={2}
          className={cn("fill-background", strokeClass)}
        />
      ) : (
        <circle cx={cx} cy={MID_Y} r={3.5} className={fillClass} />
      )}
    </svg>
  );
}

function CommitBadges({ badges }: { badges: readonly CommitRefBadge[] }) {
  const visible = badges.slice(0, 2);
  const hiddenCount = badges.length - visible.length;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {visible.map((badge) => (
        <span
          key={`${badge.kind}:${badge.label}`}
          title={badge.label}
          className={cn(
            "inline-flex h-5 max-w-36 items-center gap-1 rounded-md border px-1.5 font-mono text-[10px] leading-none",
            badge.isHead
              ? "border-border bg-surface-elevated font-medium text-foreground"
              : "border-border/70 bg-muted/60 text-muted-foreground",
          )}
        >
          {badge.kind === "tag" ? (
            <Tag aria-hidden="true" className="size-2.5 shrink-0" />
          ) : (
            <GitBranch
              aria-hidden="true"
              className={cn(
                "size-2.5 shrink-0",
                badge.isHead
                  ? "text-green-600 dark:text-green-400"
                  : badge.kind === "synced"
                    ? "text-sky-600 dark:text-sky-400"
                    : "text-muted-foreground",
              )}
            />
          )}
          <span className="truncate">{badge.label}</span>
        </span>
      ))}
      {hiddenCount > 0 && (
        <span className="text-[11px] text-muted-foreground tabular-nums">+{hiddenCount}</span>
      )}
    </span>
  );
}
