import type { GitBranchesInfo } from "@sololab/desktop/api";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronsUpDown, GitBranch, Globe, Loader2, Plus } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../../components/ui/command.tsx";
import { Field, FieldLabel } from "../../components/ui/field.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import {
  branchDisplayLabel,
  filterGitBranches,
  quickCreateBranchName,
  validateNewBranchName,
} from "../../lib/coding/git-branch.ts";
import { gitCreateBranch, gitListBranches, gitSwitchBranch } from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";

const CURRENT_HEAD_VALUE = "__current__";
const commandItemClass =
  "cursor-pointer data-[disabled=true]:cursor-default data-selected:bg-accent data-selected:text-accent-foreground";

/** 切分支或新建分支后，把跟工作区分支、改动、文件树有关的查询缓存一起失效刷新。 */
export async function invalidateProjectGitQueries(queryClient: QueryClient, project: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-branches", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-overview", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-log", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-commit-detail", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-uncommitted", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "git-file-diff", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "fs-git-status", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "fs-dir", project] }),
    queryClient.invalidateQueries({ queryKey: ["workspace", "fs-file", project] }),
  ]);
}

/**
 * Git 分支选择与新建组件，支持新聊天输入框上方（composer）与会话面板（panel）两种样式。
 * 支持搜索并切换已有本地/远端分支，以及新建本地分支并立即切过去。
 */
export function CodingBranchPicker({
  project,
  variant = "composer",
  open,
  onOpenChange,
  disabled,
  activeTurnRunning,
  onError,
}: {
  project: string;
  variant?: "composer" | "panel";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  activeTurnRunning?: boolean;
  onError?: (message: string | undefined) => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [switching, setSwitching] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");
  const [startPoint, setStartPoint] = useState(CURRENT_HEAD_VALUE);
  const [createError, setCreateError] = useState<string>();
  const [creating, setCreating] = useState(false);

  const createFormId = useId();
  const startPointSelectId = useId();
  // 从 Popover 点「新建分支」切到 Dialog 时，拦掉 Popover 关闭后的焦点回退，免得抢走弹窗输入框焦点。
  const openingCreateRef = useRef(false);

  const branchesQuery = useQuery({
    queryKey: ["workspace", "git-branches", project],
    enabled: isDesktop && Boolean(project),
    retry: false,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    queryFn: () => gitListBranches(project),
  });

  const info: GitBranchesInfo | undefined = branchesQuery.data;
  const displayBranch = info?.isGitRepo ? branchDisplayLabel(info) : null;
  const isPanel = variant === "panel";

  // 每次打开面板清空上次搜索词并主动拉一次最新分支。
  useEffect(() => {
    if (!open) return;
    setQuery("");
    void branchesQuery.refetch();
  }, [open, branchesQuery.refetch]);

  // Agent 执行完一轮后可能动过分支（比如切分支或建分支），同步刷新一次。
  const wasRunningRef = useRef(false);
  useEffect(() => {
    if (wasRunningRef.current && !activeTurnRunning) {
      void queryClient.invalidateQueries({ queryKey: ["workspace", "git-branches", project] });
    }
    wasRunningRef.current = Boolean(activeTurnRunning);
  }, [activeTurnRunning, project, queryClient]);

  const filtered = useMemo(
    () => (info?.isGitRepo ? filterGitBranches(info, query) : { branches: [], remoteBranches: [] }),
    [info, query],
  );
  const quickCreateName = useMemo(
    () => (info?.isGitRepo ? quickCreateBranchName(query, info) : undefined),
    [info, query],
  );
  const hasMatches = filtered.branches.length > 0 || filtered.remoteBranches.length > 0;

  if (!info?.isGitRepo || !displayBranch) return null;

  const busy = switching || creating;
  const existingLocalNames = info.branches.map((entry) => entry.name);
  const showStartPointPicker =
    !info.unborn && (info.branches.length > 1 || (info.detached && info.branches.length > 0));

  async function handleSwitchLocal(name: string) {
    if (busy) return;
    if (name === info?.current) {
      onOpenChange(false);
      return;
    }
    setSwitching(true);
    onError?.(undefined);
    try {
      await gitSwitchBranch(project, { kind: "local", name });
      onOpenChange(false);
      await invalidateProjectGitQueries(queryClient, project);
    } catch (err) {
      onOpenChange(false);
      onError?.(err instanceof Error ? err.message : "切换分支失败，请重试。");
    } finally {
      setSwitching(false);
    }
  }

  async function handleSwitchRemote(ref: string) {
    if (busy) return;
    setSwitching(true);
    onError?.(undefined);
    try {
      await gitSwitchBranch(project, { kind: "remote", ref });
      onOpenChange(false);
      await invalidateProjectGitQueries(queryClient, project);
    } catch (err) {
      onOpenChange(false);
      onError?.(err instanceof Error ? err.message : "切换远端分支失败，请重试。");
    } finally {
      setSwitching(false);
    }
  }

  function openCreateDialog(prefill?: string) {
    openingCreateRef.current = true;
    setNewBranchName(prefill ?? "");
    setStartPoint(CURRENT_HEAD_VALUE);
    setCreateError(undefined);
    onOpenChange(false);
    setCreateOpen(true);
  }

  async function handleCreateSubmit() {
    if (creating) return;
    const validationError = validateNewBranchName(newBranchName, existingLocalNames);
    if (validationError) {
      setCreateError(validationError);
      return;
    }

    const name = newBranchName.trim();
    setCreating(true);
    setCreateError(undefined);
    onError?.(undefined);
    try {
      await gitCreateBranch(project, {
        name,
        ...(startPoint !== CURRENT_HEAD_VALUE ? { startPoint } : {}),
      });
      setCreateOpen(false);
      await invalidateProjectGitQueries(queryClient, project);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "新建分支失败，请重试。");
    } finally {
      setCreating(false);
    }
  }

  const buttonTitle = activeTurnRunning
    ? "模型回复中，暂不可切换分支"
    : info.detached
      ? `游离 HEAD：${displayBranch}（点击切换或新建分支）`
      : `当前分支：${displayBranch}（点击切换或新建分支）`;

  return (
    <>
      <Popover
        modal={false}
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen && (disabled || busy)) return;
          onOpenChange(nextOpen);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size={isPanel ? "default" : "sm"}
            className={
              isPanel
                ? "-mx-2 w-[calc(100%+1rem)] min-w-0 justify-start gap-3 px-2 font-normal"
                : "min-w-0 max-w-56"
            }
            disabled={disabled || busy}
            title={buttonTitle}
            aria-label={`Git 分支，当前 ${displayBranch}`}
          >
            {busy ? (
              <Loader2
                className={isPanel ? "animate-spin text-muted-foreground" : "animate-spin"}
                aria-hidden="true"
              />
            ) : (
              <GitBranch
                aria-hidden="true"
                className={isPanel ? "text-muted-foreground" : undefined}
              />
            )}
            {isPanel ? (
              <>
                <span className="min-w-0 flex-1 truncate text-left">{displayBranch}</span>
                <ChevronsUpDown
                  aria-hidden="true"
                  className="ml-auto size-3.5 shrink-0 text-muted-foreground/70"
                />
              </>
            ) : (
              <span className="truncate">{displayBranch}</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side={isPanel ? "bottom" : "top"}
          align="start"
          sideOffset={isPanel ? 4 : 6}
          aria-label="切换或新建分支"
          className="w-64 gap-0 overflow-hidden p-0"
          onCloseAutoFocus={(event) => {
            if (openingCreateRef.current) {
              openingCreateRef.current = false;
              event.preventDefault();
            }
          }}
        >
          <Command shouldFilter={false} className="h-auto rounded-none bg-transparent p-1">
            <CommandInput
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="搜索分支…"
              disabled={busy}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !hasMatches && quickCreateName) {
                  event.preventDefault();
                  openCreateDialog(quickCreateName);
                }
              }}
            />
            <CommandList className="max-h-64">
              {info.detached && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">
                  当前处于游离 HEAD（{info.detachedCommit ?? "HEAD"}）
                </div>
              )}
              <CommandEmpty className="py-4 text-xs text-muted-foreground">
                没有匹配的分支
              </CommandEmpty>
              {filtered.branches.length > 0 && (
                <CommandGroup heading="本地分支">
                  {filtered.branches.map((entry) => (
                    <CommandItem
                      key={`local:${entry.name}`}
                      value={`local:${entry.name}`}
                      disabled={busy || entry.checkedOutElsewhere}
                      data-checked={entry.current ? "true" : undefined}
                      onSelect={() => void handleSwitchLocal(entry.name)}
                      title={
                        entry.checkedOutElsewhere
                          ? `分支「${entry.name}」已在其他 worktree 打开`
                          : entry.upstream
                            ? `${entry.name} -> ${entry.upstream}`
                            : entry.name
                      }
                      className={commandItemClass}
                    >
                      <GitBranch aria-hidden="true" className="text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                      {entry.checkedOutElsewhere && (
                        <CommandShortcut className="tracking-normal">其他 worktree</CommandShortcut>
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {filtered.remoteBranches.length > 0 && (
                <CommandGroup heading="远端分支">
                  {filtered.remoteBranches.map((remote) => (
                    <CommandItem
                      key={`remote:${remote.ref}`}
                      value={`remote:${remote.ref}`}
                      disabled={busy}
                      onSelect={() => void handleSwitchRemote(remote.ref)}
                      title={`切到本地分支「${remote.name}」并跟踪 ${remote.ref}`}
                      className={commandItemClass}
                    >
                      <Globe aria-hidden="true" className="text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{remote.ref}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
          <div className="border-t border-border p-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              className="h-8 w-full justify-start gap-2 rounded-md px-2 font-normal"
              onClick={() => openCreateDialog(quickCreateName)}
            >
              <Plus aria-hidden="true" className="size-4 shrink-0" />
              <span className="truncate">
                {quickCreateName ? `新建分支「${quickCreateName}」` : "新建分支"}
              </span>
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <Dialog
        open={createOpen}
        onOpenChange={(nextOpen) => {
          if (!creating) setCreateOpen(nextOpen);
        }}
        size="s"
        title="新建分支"
        description={
          info.unborn
            ? "当前仓库还没有任何提交，新建后会切换到新分支名。"
            : "创建新的本地分支并立即切换过去。"
        }
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" form={createFormId} disabled={creating}>
              {creating ? "正在创建…" : "创建并切换"}
            </Button>
          </>
        }
      >
        <form
          id={createFormId}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void handleCreateSubmit();
          }}
        >
          <TextField
            label="分支名称"
            value={newBranchName}
            onChange={(event) => {
              setNewBranchName(event.target.value);
              if (createError) setCreateError(undefined);
            }}
            placeholder="feat/my-branch"
            helper={
              !showStartPointPicker && !info.unborn
                ? `将基于当前${info.current ? `分支 ${info.current}` : `提交 ${displayBranch}`} 创建`
                : undefined
            }
            error={createError}
            spellCheck={false}
            autoComplete="off"
            autoFocus
            disabled={creating}
          />
          {showStartPointPicker && (
            <Field>
              <FieldLabel htmlFor={startPointSelectId}>基于</FieldLabel>
              <Select value={startPoint} onValueChange={setStartPoint} disabled={creating}>
                <SelectTrigger id={startPointSelectId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value={CURRENT_HEAD_VALUE}>
                    {info.current ? `当前分支（${info.current}）` : `当前提交（${displayBranch}）`}
                  </SelectItem>
                  {info.branches
                    .filter((entry) => entry.name !== info.current)
                    .map((entry) => (
                      <SelectItem key={entry.name} value={entry.name}>
                        {entry.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </form>
      </Dialog>
    </>
  );
}
