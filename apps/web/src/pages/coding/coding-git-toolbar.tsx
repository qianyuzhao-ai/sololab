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
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { cn } from "../../lib/utils.ts";

const OP_LABEL: Record<GitOperationState, string> = {
  merge: "合并",
  rebase: "变基",
  "cherry-pick": "拣选",
  revert: "撤销",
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
}) {
  const busy = Boolean(busyAction);
  const currentEntry = overview.localBranches.find((b) => b.current);
  const hasRemotes = (overview.remotes?.length ?? 0) > 0;
  const hasUpstream = Boolean(currentEntry?.upstream);
  const ahead = currentEntry?.ahead ?? 0;
  const behind = currentEntry?.behind ?? 0;
  const conflictCount = overview.conflictCount ?? 0;
  const canPull = hasRemotes && !overview.detached && !overview.unborn && hasUpstream;
  const canPush = hasRemotes && !overview.detached && !overview.unborn;

  return (
    <div className="flex shrink-0 flex-col border-b border-border bg-background">
      <div
        role="toolbar"
        aria-label="Git 操作台"
        className="flex flex-wrap items-center gap-1 px-2.5 py-1.5"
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
            {overview.currentBranch ?? (overview.headShort ? `游离 ${overview.headShort}` : "HEAD")}
          </span>
          {ahead > 0 && (
            <span
              className="rounded-sm bg-sky-500/12 px-1 py-0.5 text-[11px] leading-none font-medium text-sky-600 tabular-nums dark:text-sky-400"
              title={`本地领先远端 ${ahead} 个提交`}
            >
              ↑{ahead}
            </span>
          )}
          {behind > 0 && (
            <span
              className="rounded-sm bg-amber-500/15 px-1 py-0.5 text-[11px] leading-none font-medium text-amber-700 tabular-nums dark:text-amber-300"
              title={`落后远端 ${behind} 个提交`}
            >
              ↓{behind}
            </span>
          )}
          {currentEntry?.upstreamGone && (
            <span
              className="rounded-sm border border-border px-1 py-0.5 text-[10px] leading-none text-muted-foreground"
              title="上游远端分支已被删除"
            >
              远端已删
            </span>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!hasRemotes || busy}
          onClick={onFetch}
          title={
            hasRemotes ? "从远端获取全部引用并清理过期分支（Fetch --prune）" : "未配置远程仓库"
          }
        >
          {busyAction === "fetch" ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <CloudDownload aria-hidden="true" />
          )}
          <span>获取</span>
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
                ? "未配置远程仓库"
                : overview.detached
                  ? "游离 HEAD 不可直接拉取"
                  : !hasUpstream
                    ? "当前分支未关联上游分支"
                    : "从上游拉取更新当前分支（Pull）"
            }
            className="rounded-r-none border-r-0"
          >
            {busyAction === "pull" ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : (
              <ArrowDownToLine aria-hidden="true" />
            )}
            <span>拉取{behind > 0 ? ` (${behind})` : ""}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canPull || busy}
                aria-label="选择拉取方式"
                title="选择拉取方式"
                className="rounded-l-none px-1.5"
              >
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-max whitespace-nowrap">
              <DropdownMenuItem onSelect={() => onPull("merge")}>
                拉取并合并（Merge）
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPull("rebase")}>
                拉取并变基（Rebase）
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPull("ff-only")}>
                仅快进更新（FF-only）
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
                ? "未配置远程仓库"
                : overview.detached
                  ? "游离 HEAD 不可推送，请先新建分支"
                  : overview.unborn
                    ? "还没有任何提交"
                    : hasUpstream
                      ? "推送当前分支到远端（Push）"
                      : "推送并发布当前分支到远端（Push -u）"
            }
            className="rounded-r-none border-r-0"
          >
            {busyAction === "push" ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : (
              <ArrowUpFromLine aria-hidden="true" />
            )}
            <span>{hasUpstream ? `推送${ahead > 0 ? ` (${ahead})` : ""}` : "发布分支"}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!hasRemotes || overview.unborn || busy}
                aria-label="更多推送选项"
                title="更多推送选项"
                className="rounded-l-none px-1.5"
              >
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-max whitespace-nowrap">
              <DropdownMenuItem disabled={!canPush} onSelect={() => onPush()}>
                {hasUpstream ? "推送当前分支" : "推送并设为上游分支（-u）"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPush({ tags: true })}>
                推送所有本地标签（--tags）
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canPush}
                onSelect={onForcePushWithLease}
                className="text-destructive focus:text-destructive"
              >
                安全强推（--force-with-lease）…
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
          title="基于当前分支新建本地分支"
        >
          <Plus aria-hidden="true" />
          <span>新建分支</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || overview.unborn || overview.uncommittedCount === 0}
          onClick={onSaveStash}
          title="将当前工作区改动暂存到储藏（Stash）"
        >
          <Archive aria-hidden="true" />
          <span>储藏</span>
        </Button>

        {overview.uncommittedCount > 0 && (
          <button
            type="button"
            onClick={onOpenUncommitted}
            className={cn(
              "ml-auto inline-flex h-7 items-center rounded-md px-2.5 text-xs font-medium transition-colors hover:bg-accent",
              conflictCount > 0
                ? "bg-destructive/15 text-destructive"
                : "bg-amber-500/12 text-amber-700 dark:text-amber-300",
            )}
          >
            {conflictCount > 0
              ? `${conflictCount} 个冲突 · ${overview.uncommittedCount} 个改动`
              : `${overview.uncommittedCount} 个未提交改动`}
          </button>
        )}
      </div>

      {overview.operationState && (
        <section
          aria-label="进行中的 Git 操作"
          className="flex flex-wrap items-center gap-2 border-t border-border bg-amber-500/10 px-3 py-1.5 text-xs"
        >
          <AlertTriangle
            aria-hidden="true"
            className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
          />
          <span className="font-medium text-foreground">
            正在进行{OP_LABEL[overview.operationState]}
          </span>
          {conflictCount > 0 ? (
            <span className="text-muted-foreground">
              存在 {conflictCount} 个未解决的冲突文件，解决并暂存后点击继续
            </span>
          ) : (
            <span className="text-muted-foreground">所有冲突已解决，可以继续完成操作</span>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {conflictCount > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={onOpenUncommitted}>
                查看冲突
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={busy || conflictCount > 0}
              onClick={onOperationContinue}
            >
              继续{OP_LABEL[overview.operationState]}
            </Button>
            {overview.operationState === "rebase" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={onOperationSkip}
              >
                跳过此提交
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
              中止
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
