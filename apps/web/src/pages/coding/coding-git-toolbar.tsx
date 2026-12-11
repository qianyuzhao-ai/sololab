import type { GitOperationState, GitRepoOverview } from "@sololab/desktop/api";
import {
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  CloudDownload,
  GitBranch,
  LoaderCircle,
  Plus,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";

const OP_LABEL_KEY: Record<GitOperationState, MessageKey> = {
  merge: "git.op.merge",
  rebase: "git.op.rebase",
  "cherry-pick": "git.op.cherryPick",
  revert: "git.op.revert",
};

/**
 * Git 操作台顶部工具栏：当前分支领先/落后状态、Fetch / Pull / Push、建分支/储藏入口，
 * 以及进行中的合并/变基/拣选冲突控制横幅。
 */
export function CodingGitToolbar({
  overview,
  busyAction,
  onFetch,
  onPull,
  onPush,
  onForcePushWithLease,
  onCreateBranch,
  onSaveStash,
  onOpenUncommitted,
  onOperationContinue,
  onOperationSkip,
  onOperationAbort,
  actions,
}: {
  overview: GitRepoOverview;
  busyAction: string | null;
  onFetch: () => void;
  onPull: (mode?: "merge" | "rebase" | "ff-only") => void;
  onPush: (options?: { tags?: boolean }) => void;
  onForcePushWithLease: () => void;
  onCreateBranch: () => void;
  onSaveStash: () => void;
  onOpenUncommitted: () => void;
  onOperationContinue: () => void;
  onOperationSkip: () => void;
  onOperationAbort: () => void;
  /** 放在工具栏最右侧的面板控制按钮（开关侧栏、刷新等）。 */
  actions?: ReactNode;
}) {
  const { t } = useT();
  const busy = Boolean(busyAction);
  const currentEntry = overview.localBranches.find((b) => b.current);
  const hasRemotes = (overview.remotes?.length ?? 0) > 0;
  const hasUpstream = Boolean(currentEntry?.upstream);
  const ahead = currentEntry?.ahead ?? 0;
  const behind = currentEntry?.behind ?? 0;
  const conflictCount = overview.conflictCount ?? 0;
  const canPull = hasRemotes && !overview.detached && !overview.unborn && hasUpstream;
  const canPush = hasRemotes && !overview.detached && !overview.unborn;

  const toolbarButtonClass =
    "h-7 rounded-md border-border/75 bg-surface-elevated/55 text-xs hover:bg-surface-elevated";

  return (
    <div className="flex shrink-0 flex-col border-b border-border/60 bg-background">
      <div
        role="toolbar"
        aria-label={t("git.toolbar.aria")}
        className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5"
      >
        <div
          className="mr-1 flex min-w-0 items-center gap-1.5 text-xs"
          title={
            currentEntry?.upstream
              ? `${currentEntry.name} → ${currentEntry.upstream}`
              : (overview.currentBranch ?? overview.headShort ?? "HEAD")
          }
        >
          <GitBranch aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="max-w-36 truncate font-medium text-foreground">
            {overview.currentBranch ??
              (overview.headShort ? t("git.detachedShort", { sha: overview.headShort }) : "HEAD")}
          </span>
          {ahead > 0 && (
            <span
              className="rounded-md bg-sky-500/12 px-1.5 py-0.5 text-[11px] leading-none font-medium text-sky-600 tabular-nums dark:text-sky-400"
              title={t("git.toolbar.aheadTitle", { count: ahead })}
            >
              ↑{ahead}
            </span>
          )}
          {behind > 0 && (
            <span
              className="rounded-md bg-amber-500/12 px-1.5 py-0.5 text-[11px] leading-none font-medium text-amber-600 tabular-nums dark:text-amber-400"
              title={t("git.toolbar.behindTitle", { count: behind })}
            >
              ↓{behind}
            </span>
          )}
          {currentEntry?.upstreamGone && (
            <span
              className="rounded-md border border-border/70 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground"
              title={t("git.toolbar.upstreamGoneTitle")}
            >
              {t("git.toolbar.upstreamGoneBadge")}
            </span>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!hasRemotes || busy}
          onClick={onFetch}
          title={hasRemotes ? t("git.toolbar.fetchTitle") : t("git.picker.noRemote")}
          className={toolbarButtonClass}
        >
          {busyAction === "fetch" ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <CloudDownload aria-hidden="true" />
          )}
          <span>{t("git.toolbar.fetch")}</span>
        </Button>

        <div className="inline-flex items-center">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canPull || busy}
            onClick={() => onPull()}
            title={
              !hasRemotes
                ? t("git.picker.noRemote")
                : overview.detached
                  ? t("git.toolbar.pullDetachedTitle")
                  : !hasUpstream
                    ? t("git.toolbar.pullNoUpstreamTitle")
                    : t("git.toolbar.pullTitle")
            }
            className={cn(toolbarButtonClass, "rounded-r-none border-r-0")}
          >
            {busyAction === "pull" ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : (
              <ArrowDownToLine aria-hidden="true" />
            )}
            <span>
              {behind > 0 ? t("git.toolbar.pullCount", { count: behind }) : t("git.toolbar.pull")}
            </span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canPull || busy}
                aria-label={t("git.toolbar.pullModeAria")}
                title={t("git.toolbar.pullModeAria")}
                className={cn(toolbarButtonClass, "rounded-l-none px-1.5")}
              >
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-max whitespace-nowrap">
              <DropdownMenuItem onSelect={() => onPull("merge")}>
                {t("git.toolbar.pullMerge")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPull("rebase")}>
                {t("git.toolbar.pullRebase")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPull("ff-only")}>
                {t("git.toolbar.pullFfOnly")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="inline-flex items-center">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canPush || busy}
            onClick={() => onPush()}
            title={
              !hasRemotes
                ? t("git.picker.noRemote")
                : overview.detached
                  ? t("git.toolbar.pushDetachedTitle")
                  : overview.unborn
                    ? t("git.picker.pushUnbornTitle")
                    : hasUpstream
                      ? t("git.toolbar.pushUpstreamTitle")
                      : t("git.toolbar.pushPublishTitle")
            }
            className={cn(toolbarButtonClass, "rounded-r-none border-r-0")}
          >
            {busyAction === "push" ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : (
              <ArrowUpFromLine aria-hidden="true" />
            )}
            <span>
              {hasUpstream
                ? ahead > 0
                  ? t("git.toolbar.pushCount", { count: ahead })
                  : t("git.toolbar.push")
                : t("git.toolbar.publishBranch")}
            </span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!hasRemotes || overview.unborn || busy}
                aria-label={t("git.toolbar.pushMoreAria")}
                title={t("git.toolbar.pushMoreAria")}
                className={cn(toolbarButtonClass, "rounded-l-none px-1.5")}
              >
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-max whitespace-nowrap">
              <DropdownMenuItem disabled={!canPush} onSelect={() => onPush()}>
                {hasUpstream ? t("git.toolbar.pushCurrent") : t("git.toolbar.pushSetUpstream")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPush({ tags: true })}>
                {t("git.toolbar.pushTags")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canPush}
                onSelect={onForcePushWithLease}
                className="text-destructive focus:text-destructive"
              >
                {t("git.toolbar.forcePushLease")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={onCreateBranch}
          title={t("git.toolbar.newBranchTitle")}
          className={toolbarButtonClass}
        >
          <Plus aria-hidden="true" />
          <span>{t("git.toolbar.newBranch")}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || overview.unborn || overview.uncommittedCount === 0}
          onClick={onSaveStash}
          title={t("git.toolbar.stashTitle")}
          className={toolbarButtonClass}
        >
          <Archive aria-hidden="true" />
          <span>{t("git.toolbar.stash")}</span>
        </Button>

        {(overview.uncommittedCount > 0 || actions) && (
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {overview.uncommittedCount > 0 && (
              <button
                type="button"
                onClick={onOpenUncommitted}
                className={cn(
                  "inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors hover:bg-accent",
                  conflictCount > 0
                    ? "bg-destructive/15 text-destructive"
                    : "bg-amber-500/12 text-amber-600 dark:text-amber-400",
                )}
              >
                {conflictCount > 0
                  ? t("git.toolbar.uncommittedConflicts", {
                      conflicts: conflictCount,
                      changes: overview.uncommittedCount,
                    })
                  : t("git.toolbar.uncommittedChanges", { count: overview.uncommittedCount })}
              </button>
            )}
            {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
          </div>
        )}
      </div>

      {overview.operationState && (
        <section
          aria-label={t("git.toolbar.opBannerAria")}
          className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-amber-500/10 px-3 py-1.5 text-xs"
        >
          <AlertTriangle
            aria-hidden="true"
            className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
          />
          <span className="font-medium text-foreground">
            {t("git.toolbar.opInProgress", { op: t(OP_LABEL_KEY[overview.operationState]) })}
          </span>
          {conflictCount > 0 ? (
            <span className="text-muted-foreground">
              {t("git.toolbar.opHasConflicts", { count: conflictCount })}
            </span>
          ) : (
            <span className="text-muted-foreground">{t("git.toolbar.opReady")}</span>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {conflictCount > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={onOpenUncommitted}>
                {t("git.toolbar.viewConflicts")}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={busy || conflictCount > 0}
              onClick={onOperationContinue}
            >
              {t("git.toolbar.opContinue", { op: t(OP_LABEL_KEY[overview.operationState]) })}
            </Button>
            {overview.operationState === "rebase" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={onOperationSkip}
              >
                {t("git.toolbar.opSkip")}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onOperationAbort}
              className="text-destructive hover:text-destructive"
            >
              {t("git.toolbar.opAbort")}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
