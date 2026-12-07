import type { GitRepoOverview } from "@sololab/desktop/api";
import { AlertTriangle, FolderOpen } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Field, FieldLabel } from "../../components/ui/field.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { validateNewBranchName } from "../../lib/coding/git-branch.ts";
import { cn } from "../../lib/utils.ts";

export type GitDialogState =
  | {
      kind: "create-branch";
      defaultStartPoint?: string;
      startPointLabel?: string;
      prefillName?: string;
    }
  | {
      kind: "create-worktree";
      defaultStartPoint?: string;
      startPointLabel?: string;
    }
  | {
      kind: "rename-branch";
      branchName: string;
    }
  | {
      kind: "delete-branch";
      branchKind: "local" | "remote";
      branchName: string;
      upstream?: string;
      upstreamGone?: boolean;
    }
  | {
      kind: "create-tag";
      target?: string;
      targetLabel?: string;
    }
  | {
      kind: "delete-tag";
      tagName: string;
    }
  | {
      kind: "stash-save";
    }
  | {
      kind: "stash-branch";
      stashRef: string;
      stashMessage?: string;
    }
  | {
      kind: "reset-commit";
      sha: string;
      shortSha: string;
      subject: string;
    }
  | {
      kind: "merge-branch";
      refName: string;
      displayName: string;
    }
  | {
      kind: "confirm-action";
      title: string;
      description: string;
      confirmLabel: string;
      destructive?: boolean;
      allowUntrackedOption?: boolean;
      defaultIncludeUntracked?: boolean;
      untrackedOptionLabel?: string;
      onConfirm: (opts: { includeUntracked: boolean }) => Promise<void>;
    };

const CURRENT_HEAD_OPTION = "__current__";

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function buildDefaultWorktreePath(
  projectPath: string | undefined,
  branchName: string,
  parentOverride?: string,
): string {
  const trimmedProject = projectPath?.replace(/\/+$/, "") ?? "";
  const lastSlash = trimmedProject.lastIndexOf("/");
  const repoName =
    (lastSlash >= 0 ? trimmedProject.slice(lastSlash + 1) : trimmedProject) || "repo";
  const parentDir =
    parentOverride?.replace(/\/+$/, "") ??
    (lastSlash > 0 ? trimmedProject.slice(0, lastSlash) : lastSlash === 0 ? "/" : "");
  const slug = branchName
    .trim()
    .replace(/[/\\:\s]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const folderName = slug ? `${repoName}-${slug}` : `${repoName}-worktree`;
  if (!parentDir) return folderName;
  return parentDir === "/" ? `/${folderName}` : `${parentDir}/${folderName}`;
}

/** Git 操作台弹窗集合：新建/重命名/删除分支、工作树、标签、储藏、合并、Reset 与危险操作确认。 */
export function CodingGitDialogs({
  state,
  overview,
  projectPath,
  onClose,
  onCreateBranch,
  onCreateWorktree,
  canOpenWorktree = false,
  onPickWorktreeParentDir,
  onRenameBranch,
  onDeleteBranch,
  onCreateTag,
  onDeleteTag,
  onSaveStash,
  onBranchFromStash,
  onResetCommit,
  onMergeBranch,
}: {
  state: GitDialogState | null;
  overview?: GitRepoOverview;
  projectPath?: string;
  onClose: () => void;
  onCreateBranch: (input: {
    name: string;
    startPoint?: string;
    checkout: boolean;
  }) => Promise<void>;
  onCreateWorktree?: (input: {
    path: string;
    branch: string;
    createBranch: boolean;
    startPoint?: string;
    openAfterCreate: boolean;
  }) => Promise<void>;
  canOpenWorktree?: boolean;
  onPickWorktreeParentDir?: () => Promise<string | null>;
  onRenameBranch: (input: { oldName: string; newName: string }) => Promise<void>;
  onDeleteBranch: (input: {
    kind: "local" | "remote";
    name: string;
    force?: boolean;
    deleteRemote?: boolean;
  }) => Promise<void>;
  onCreateTag: (input: {
    name: string;
    target?: string;
    message?: string;
    push?: boolean;
  }) => Promise<void>;
  onDeleteTag: (input: { name: string; deleteRemote?: boolean }) => Promise<void>;
  onSaveStash: (input: { message?: string; includeUntracked: boolean }) => Promise<void>;
  onBranchFromStash: (input: { ref: string; branchName: string }) => Promise<void>;
  onResetCommit: (input: { sha: string; mode: "soft" | "mixed" | "hard" }) => Promise<void>;
  onMergeBranch: (input: { ref: string; noFf: boolean }) => Promise<void>;
}) {
  const formId = useId();
  const selectId = useId();
  const check1Id = useId();
  const check2Id = useId();
  const noteId = useId();

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  // 表单字段状态：每次打开不同弹窗时重置。
  const [nameInput, setNameInput] = useState("");
  const [startPoint, setStartPoint] = useState(CURRENT_HEAD_OPTION);
  const [checkoutAfterCreate, setCheckoutAfterCreate] = useState(true);
  const [forceDelete, setForceDelete] = useState(false);
  const [deleteRemoteAlso, setDeleteRemoteAlso] = useState(false);
  const [tagMessage, setTagMessage] = useState("");
  const [pushTagAfterCreate, setPushTagAfterCreate] = useState(false);
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [resetMode, setResetMode] = useState<"soft" | "mixed" | "hard">("mixed");
  const [mergeNoFf, setMergeNoFf] = useState(false);
  const [wtCreateBranch, setWtCreateBranch] = useState(true);
  const [wtExistingBranch, setWtExistingBranch] = useState("");
  const [wtPath, setWtPath] = useState("");
  const [wtPathEdited, setWtPathEdited] = useState(false);
  const [wtParentOverride, setWtParentOverride] = useState<string>();
  const [wtOpenAfterCreate, setWtOpenAfterCreate] = useState(true);
  const initContextRef = useRef({ projectPath, localBranches: overview?.localBranches });
  initContextRef.current = { projectPath, localBranches: overview?.localBranches };

  useEffect(() => {
    setError(undefined);
    setSubmitting(false);
    if (!state) return;

    switch (state.kind) {
      case "create-branch":
        setNameInput(state.prefillName ?? "");
        setStartPoint(state.defaultStartPoint ?? CURRENT_HEAD_OPTION);
        setCheckoutAfterCreate(true);
        break;
      case "create-worktree": {
        const firstReusable = (initContextRef.current.localBranches ?? []).find(
          (b) => !b.current && !b.checkedOutElsewhere,
        );
        setWtCreateBranch(true);
        setNameInput("");
        setWtExistingBranch(firstReusable?.name ?? "");
        setStartPoint(state.defaultStartPoint ?? CURRENT_HEAD_OPTION);
        setWtParentOverride(undefined);
        setWtPathEdited(false);
        setWtPath(buildDefaultWorktreePath(initContextRef.current.projectPath, ""));
        setWtOpenAfterCreate(true);
        break;
      }
      case "rename-branch":
        setNameInput(state.branchName);
        break;
      case "delete-branch":
        setForceDelete(false);
        setDeleteRemoteAlso(false);
        break;
      case "create-tag":
        setNameInput("");
        setTagMessage("");
        setPushTagAfterCreate(false);
        break;
      case "delete-tag":
        setDeleteRemoteAlso(false);
        break;
      case "stash-save":
        setNameInput("");
        setIncludeUntracked(true);
        break;
      case "stash-branch":
        setNameInput("");
        break;
      case "reset-commit":
        setResetMode("mixed");
        break;
      case "merge-branch":
        setMergeNoFf(false);
        break;
      case "confirm-action":
        setIncludeUntracked(state.defaultIncludeUntracked ?? false);
        break;
    }
  }, [state]);

  if (!state) return null;

  const existingLocalNames = (overview?.localBranches ?? []).map((b) => b.name);
  const hasRemotes = (overview?.remotes?.length ?? 0) > 0;
  const closeIfIdle = (nextOpen: boolean) => {
    if (!nextOpen && !submitting) onClose();
  };

  if (state.kind === "create-branch") {
    const startOptions = [
      ...(state.defaultStartPoint
        ? [
            {
              value: state.defaultStartPoint,
              label: state.startPointLabel ?? state.defaultStartPoint,
            },
          ]
        : []),
      {
        value: CURRENT_HEAD_OPTION,
        label: overview?.currentBranch
          ? `当前分支（${overview.currentBranch}）`
          : `当前提交（${overview?.headShort ?? "HEAD"}）`,
      },
      ...(overview?.localBranches ?? [])
        .filter(
          (b) =>
            b.name !== state.defaultStartPoint &&
            `refs/heads/${b.name}` !== state.defaultStartPoint,
        )
        .map((b) => ({ value: b.name, label: b.name })),
    ];

    const submitCreate = async () => {
      if (submitting) return;
      const err = validateNewBranchName(nameInput, existingLocalNames);
      if (err) {
        setError(err);
        return;
      }
      setSubmitting(true);
      setError(undefined);
      try {
        await onCreateBranch({
          name: nameInput.trim(),
          ...(startPoint !== CURRENT_HEAD_OPTION ? { startPoint } : {}),
          checkout: checkoutAfterCreate,
        });
        onClose();
      } catch (e) {
        setError(errorText(e, "新建分支失败，请重试。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="新建分支"
        description={
          overview?.unborn
            ? "当前仓库还没有任何提交，创建后将切换分支名。"
            : "基于指定分支、标签或提交创建新的本地分支。"
        }
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting ? "正在创建…" : checkoutAfterCreate ? "创建并切换" : "仅创建分支"}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitCreate();
          }}
        >
          <TextField
            label="分支名称"
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (error) setError(undefined);
            }}
            placeholder="feat/my-branch"
            error={error}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            disabled={submitting}
          />
          {!overview?.unborn && (
            <Field>
              <FieldLabel htmlFor={selectId}>基于起点</FieldLabel>
              <Select value={startPoint} onValueChange={setStartPoint} disabled={submitting}>
                <SelectTrigger id={selectId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {startOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <div className="flex items-center gap-2 pt-0.5">
            <Checkbox
              id={check1Id}
              checked={checkoutAfterCreate}
              onCheckedChange={(v) => setCheckoutAfterCreate(v === true)}
              disabled={submitting || Boolean(overview?.unborn)}
            />
            <label
              htmlFor={check1Id}
              className="cursor-pointer select-none text-xs text-foreground"
            >
              创建后立即切换到新分支
            </label>
          </div>
        </form>
      </Dialog>
    );
  }

  if (state.kind === "create-worktree") {
    const reusableBranches = (overview?.localBranches ?? []).filter(
      (b) => !b.current && !b.checkedOutElsewhere,
    );
    const startOptions = [
      ...(state.defaultStartPoint
        ? [
            {
              value: state.defaultStartPoint,
              label: state.startPointLabel ?? state.defaultStartPoint,
            },
          ]
        : []),
      {
        value: CURRENT_HEAD_OPTION,
        label: overview?.currentBranch
          ? `当前分支（${overview.currentBranch}）`
          : `当前提交（${overview?.headShort ?? "HEAD"}）`,
      },
      ...(overview?.localBranches ?? [])
        .filter(
          (b) =>
            b.name !== state.defaultStartPoint &&
            `refs/heads/${b.name}` !== state.defaultStartPoint,
        )
        .map((b) => ({ value: b.name, label: b.name })),
    ];

    const activeBranchForPath = wtCreateBranch ? nameInput : wtExistingBranch;

    const handlePickParentDir = async () => {
      if (!onPickWorktreeParentDir || submitting) return;
      const picked = await onPickWorktreeParentDir();
      if (!picked) return;
      setWtParentOverride(picked);
      setWtPathEdited(false);
      setWtPath(buildDefaultWorktreePath(projectPath, activeBranchForPath, picked));
      if (error) setError(undefined);
    };

    const submitWorktree = async () => {
      if (submitting || !onCreateWorktree) return;
      const trimmedPath = wtPath.trim();
      if (!trimmedPath.startsWith("/")) {
        setError("工作树目录必须是绝对路径。");
        return;
      }
      let targetBranch = "";
      if (wtCreateBranch) {
        const branchErr = validateNewBranchName(nameInput, existingLocalNames);
        if (branchErr) {
          setError(branchErr);
          return;
        }
        targetBranch = nameInput.trim();
      } else {
        if (!wtExistingBranch) {
          setError("请选择一个未检出的本地分支。");
          return;
        }
        targetBranch = wtExistingBranch;
      }

      setSubmitting(true);
      setError(undefined);
      try {
        await onCreateWorktree({
          path: trimmedPath,
          branch: targetBranch,
          createBranch: wtCreateBranch,
          ...(wtCreateBranch && startPoint !== CURRENT_HEAD_OPTION ? { startPoint } : {}),
          openAfterCreate: canOpenWorktree ? wtOpenAfterCreate : false,
        });
        onClose();
      } catch (e) {
        setError(errorText(e, "创建工作树失败，请重试。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="新建工作树"
        description="在独立目录创建并行工作区，无需切换当前分支即可并行开发。"
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" form={formId} disabled={submitting || !onCreateWorktree}>
              {submitting ? "正在创建…" : "创建工作树"}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitWorktree();
          }}
        >
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted/60 p-1">
            <Button
              type="button"
              size="xs"
              variant={wtCreateBranch ? "secondary" : "ghost"}
              disabled={submitting}
              onClick={() => {
                setWtCreateBranch(true);
                if (!wtPathEdited) {
                  setWtPath(buildDefaultWorktreePath(projectPath, nameInput, wtParentOverride));
                }
                if (error) setError(undefined);
              }}
            >
              新建分支
            </Button>
            <Button
              type="button"
              size="xs"
              variant={!wtCreateBranch ? "secondary" : "ghost"}
              disabled={submitting || reusableBranches.length === 0}
              title={
                reusableBranches.length === 0
                  ? "当前没有未检出的本地分支可复用"
                  : "检出已有但未在任何工作区打开的本地分支"
              }
              onClick={() => {
                setWtCreateBranch(false);
                if (!wtPathEdited) {
                  setWtPath(
                    buildDefaultWorktreePath(projectPath, wtExistingBranch, wtParentOverride),
                  );
                }
                if (error) setError(undefined);
              }}
            >
              已有本地分支
            </Button>
          </div>

          {wtCreateBranch ? (
            <>
              <TextField
                label="新分支名称"
                value={nameInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setNameInput(val);
                  if (!wtPathEdited) {
                    setWtPath(buildDefaultWorktreePath(projectPath, val, wtParentOverride));
                  }
                  if (error) setError(undefined);
                }}
                placeholder="feat/parallel-task"
                autoFocus
                spellCheck={false}
                autoComplete="off"
                disabled={submitting}
              />
              {!overview?.unborn && (
                <Field>
                  <FieldLabel htmlFor={selectId}>基于起点</FieldLabel>
                  <Select value={startPoint} onValueChange={setStartPoint} disabled={submitting}>
                    <SelectTrigger id={selectId} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {startOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </>
          ) : (
            <Field>
              <FieldLabel htmlFor={selectId}>选择本地分支</FieldLabel>
              <Select
                value={wtExistingBranch}
                onValueChange={(val) => {
                  setWtExistingBranch(val);
                  if (!wtPathEdited) {
                    setWtPath(buildDefaultWorktreePath(projectPath, val, wtParentOverride));
                  }
                  if (error) setError(undefined);
                }}
                disabled={submitting}
              >
                <SelectTrigger id={selectId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {reusableBranches.map((b) => (
                    <SelectItem key={b.name} value={b.name}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <div className="flex items-end gap-1.5">
            <TextField
              label="工作树目录"
              value={wtPath}
              onChange={(e) => {
                setWtPath(e.target.value);
                setWtPathEdited(true);
                if (error) setError(undefined);
              }}
              placeholder="/path/to/repo-worktree"
              spellCheck={false}
              autoComplete="off"
              disabled={submitting}
              className="min-w-0 flex-1"
            />
            {onPickWorktreeParentDir && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submitting}
                onClick={() => void handlePickParentDir()}
                title="选择工作树所在上级目录"
                aria-label="选择目录"
                className="h-9 shrink-0"
              >
                <FolderOpen aria-hidden="true" />
              </Button>
            )}
          </div>

          {canOpenWorktree && (
            <div className="flex items-center gap-2 pt-0.5">
              <Checkbox
                id={check1Id}
                checked={wtOpenAfterCreate}
                onCheckedChange={(v) => setWtOpenAfterCreate(v === true)}
                disabled={submitting}
              />
              <label
                htmlFor={check1Id}
                className="cursor-pointer select-none text-xs text-foreground"
              >
                创建后切换到该工作树目录
              </label>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs leading-relaxed text-destructive">
              {error}
            </p>
          )}
        </form>
      </Dialog>
    );
  }

  if (state.kind === "rename-branch") {
    const submitRename = async () => {
      if (submitting) return;
      const trimmed = nameInput.trim();
      if (trimmed === state.branchName) {
        setError("新分支名称与原名称相同。");
        return;
      }
      const err = validateNewBranchName(
        trimmed,
        existingLocalNames.filter((n) => n !== state.branchName),
      );
      if (err) {
        setError(err);
        return;
      }
      setSubmitting(true);
      setError(undefined);
      try {
        await onRenameBranch({ oldName: state.branchName, newName: trimmed });
        onClose();
      } catch (e) {
        setError(errorText(e, "重命名分支失败，请重试。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="重命名分支"
        description={`将本地分支「${state.branchName}」修改为新的名称。`}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting ? "正在重命名…" : "确认重命名"}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submitRename();
          }}
        >
          <TextField
            label="新分支名称"
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (error) setError(undefined);
            }}
            error={error}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            disabled={submitting}
          />
        </form>
      </Dialog>
    );
  }

  if (state.kind === "delete-branch") {
    const isRemote = state.branchKind === "remote";
    const submitDelete = async () => {
      if (submitting) return;
      setSubmitting(true);
      setError(undefined);
      try {
        await onDeleteBranch({
          kind: state.branchKind,
          name: state.branchName,
          ...(isRemote ? {} : { force: forceDelete, deleteRemote: deleteRemoteAlso }),
        });
        onClose();
      } catch (e) {
        const msg = errorText(e, "删除分支失败。");
        setError(msg);
        if (!isRemote && (msg.includes("尚未合并") || msg.includes("not fully merged"))) {
          setForceDelete(true);
        }
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={isRemote ? "删除远端分支" : "删除本地分支"}
        description={
          isRemote
            ? `确定要永久删除远端分支「${state.branchName}」吗？此操作会影响协作者且无法撤销。`
            : `确定要删除本地分支「${state.branchName}」吗？`
        }
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void submitDelete()}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {submitting
                ? "正在删除…"
                : isRemote
                  ? "删除远端分支"
                  : forceDelete
                    ? "强制删除分支"
                    : "删除分支"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {!isRemote && (
            <>
              <div className="flex items-center gap-2">
                <Checkbox
                  id={check1Id}
                  checked={forceDelete}
                  onCheckedChange={(v) => setForceDelete(v === true)}
                  disabled={submitting}
                />
                <label
                  htmlFor={check1Id}
                  className="cursor-pointer select-none text-xs text-foreground"
                >
                  强制删除未合并的改动（-D）
                </label>
              </div>
              {state.upstream && !state.upstreamGone && (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={check2Id}
                    checked={deleteRemoteAlso}
                    onCheckedChange={(v) => setDeleteRemoteAlso(v === true)}
                    disabled={submitting}
                  />
                  <label
                    htmlFor={check2Id}
                    className="cursor-pointer select-none text-xs text-foreground"
                  >
                    同时删除远端分支（{state.upstream}）
                  </label>
                </div>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-xs leading-relaxed text-destructive">
              {error}
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  if (state.kind === "create-tag") {
    const submitTag = async () => {
      if (submitting) return;
      const trimmed = nameInput.trim();
      if (!trimmed) {
        setError("请输入标签名称。");
        return;
      }
      setSubmitting(true);
      setError(undefined);
      try {
        await onCreateTag({
          name: trimmed,
          ...(state.target ? { target: state.target } : {}),
          ...(tagMessage.trim() ? { message: tagMessage.trim() } : {}),
          push: pushTagAfterCreate,
        });
        onClose();
      } catch (e) {
        setError(errorText(e, "创建标签失败，请重试。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="新建标签"
        description={
          state.targetLabel
            ? `将在「${state.targetLabel}」上创建 Git 标签。`
            : "在当前提交上创建新的 Git 标签。"
        }
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting ? "正在创建…" : "创建标签"}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitTag();
          }}
        >
          <TextField
            label="标签名称"
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (error) setError(undefined);
            }}
            placeholder="v1.0.0"
            error={error}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            disabled={submitting}
          />
          <Field>
            <FieldLabel htmlFor={noteId}>附注说明（可选）</FieldLabel>
            <Textarea
              id={noteId}
              value={tagMessage}
              onChange={(e) => setTagMessage(e.target.value)}
              placeholder="留空则创建轻量标签；填写则创建附注标签"
              rows={2}
              className="min-h-14 text-xs"
              disabled={submitting}
            />
          </Field>
          {hasRemotes && (
            <div className="flex items-center gap-2">
              <Checkbox
                id={check1Id}
                checked={pushTagAfterCreate}
                onCheckedChange={(v) => setPushTagAfterCreate(v === true)}
                disabled={submitting}
              />
              <label
                htmlFor={check1Id}
                className="cursor-pointer select-none text-xs text-foreground"
              >
                创建后立即推送到远程仓库
              </label>
            </div>
          )}
        </form>
      </Dialog>
    );
  }

  if (state.kind === "delete-tag") {
    const submitDeleteTag = async () => {
      if (submitting) return;
      setSubmitting(true);
      setError(undefined);
      try {
        await onDeleteTag({ name: state.tagName, deleteRemote: deleteRemoteAlso });
        onClose();
      } catch (e) {
        setError(errorText(e, "删除标签失败。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="删除标签"
        description={`确定要删除本地标签「${state.tagName}」吗？`}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void submitDeleteTag()}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {submitting ? "正在删除…" : "删除标签"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {hasRemotes && (
            <div className="flex items-center gap-2">
              <Checkbox
                id={check1Id}
                checked={deleteRemoteAlso}
                onCheckedChange={(v) => setDeleteRemoteAlso(v === true)}
                disabled={submitting}
              />
              <label
                htmlFor={check1Id}
                className="cursor-pointer select-none text-xs text-foreground"
              >
                同时删除远端标签（{state.tagName}）
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs leading-relaxed text-destructive">
              {error}
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  if (state.kind === "stash-save") {
    const submitStash = async () => {
      if (submitting) return;
      setSubmitting(true);
      setError(undefined);
      try {
        await onSaveStash({
          ...(nameInput.trim() ? { message: nameInput.trim() } : {}),
          includeUntracked,
        });
        onClose();
      } catch (e) {
        setError(errorText(e, "储藏改动失败。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="储藏工作区改动"
        description="将当前未提交改动暂存到 Stash 堆栈并还原工作区。"
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting ? "正在储藏…" : "保存储藏"}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitStash();
          }}
        >
          <TextField
            label="储藏备注（可选）"
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (error) setError(undefined);
            }}
            placeholder="wip: 临时保存当前调试改动"
            error={error}
            autoFocus
            disabled={submitting}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id={check1Id}
              checked={includeUntracked}
              onCheckedChange={(v) => setIncludeUntracked(v === true)}
              disabled={submitting}
            />
            <label
              htmlFor={check1Id}
              className="cursor-pointer select-none text-xs text-foreground"
            >
              包含未跟踪的新建文件（-u）
            </label>
          </div>
        </form>
      </Dialog>
    );
  }

  if (state.kind === "stash-branch") {
    const submitStashBranch = async () => {
      if (submitting) return;
      const err = validateNewBranchName(nameInput, existingLocalNames);
      if (err) {
        setError(err);
        return;
      }
      setSubmitting(true);
      setError(undefined);
      try {
        await onBranchFromStash({ ref: state.stashRef, branchName: nameInput.trim() });
        onClose();
      } catch (e) {
        setError(errorText(e, "从储藏创建分支失败。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="基于储藏创建分支"
        description={`从 ${state.stashRef}（${state.stashMessage ?? "储藏记录"}）创建并切换新分支，成功后会自动移除该储藏。`}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting ? "正在创建…" : "创建并应用"}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submitStashBranch();
          }}
        >
          <TextField
            label="新分支名称"
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (error) setError(undefined);
            }}
            placeholder="feat/from-stash"
            error={error}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            disabled={submitting}
          />
        </form>
      </Dialog>
    );
  }

  if (state.kind === "reset-commit") {
    const modes: {
      value: "soft" | "mixed" | "hard";
      title: string;
      hint: string;
      danger?: boolean;
    }[] = [
      {
        value: "soft",
        title: "Soft（保留全部改动在暂存区）",
        hint: "仅移动分支指针，原提交改动会留在暂存区等待重新提交。",
      },
      {
        value: "mixed",
        title: "Mixed（保留改动到未暂存工作区）",
        hint: "移动分支指针并重置暂存区，工作区文件改动会全部保留。",
      },
      {
        value: "hard",
        title: "Hard（彻底丢弃后续改动）",
        hint: "危险：丢弃目标提交之后所有已跟踪文件的提交与工作区修改，无法恢复。",
        danger: true,
      },
    ];

    const submitReset = async () => {
      if (submitting) return;
      setSubmitting(true);
      setError(undefined);
      try {
        await onResetCommit({ sha: state.sha, mode: resetMode });
        onClose();
      } catch (e) {
        setError(errorText(e, "重置分支失败。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="重置当前分支到此提交"
        description={`目标提交：${state.shortSha} · ${state.subject}`}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void submitReset()}
              className={
                resetMode === "hard"
                  ? "bg-destructive text-white hover:bg-destructive/90"
                  : undefined
              }
            >
              {submitting ? "正在重置…" : resetMode === "hard" ? "强制重置（Hard）" : "执行重置"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="重置模式">
          {modes.map((item) => {
            const selected = resetMode === item.value;
            return (
              <label
                key={item.value}
                className={cn(
                  "flex cursor-pointer flex-col gap-0.5 rounded-lg border p-2.5 text-left transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  selected
                    ? item.danger
                      ? "border-destructive bg-destructive/10"
                      : "border-primary bg-accent"
                    : "border-border hover:bg-accent/50",
                  submitting && "cursor-not-allowed opacity-50",
                )}
              >
                <input
                  type="radio"
                  name="git-reset-mode"
                  value={item.value}
                  checked={selected}
                  disabled={submitting}
                  onChange={() => setResetMode(item.value)}
                  className="sr-only"
                />
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-xs font-medium",
                    item.danger && "text-destructive",
                  )}
                >
                  {item.danger && <AlertTriangle aria-hidden="true" className="size-3.5" />}
                  {item.title}
                </span>
                <span className="text-[11px] leading-relaxed text-muted-foreground">
                  {item.hint}
                </span>
              </label>
            );
          })}
          {error && (
            <p role="alert" className="pt-1 text-xs leading-relaxed text-destructive">
              {error}
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  if (state.kind === "merge-branch") {
    const submitMerge = async () => {
      if (submitting) return;
      setSubmitting(true);
      setError(undefined);
      try {
        await onMergeBranch({ ref: state.refName, noFf: mergeNoFf });
        onClose();
      } catch (e) {
        setError(errorText(e, "合并分支失败。"));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title="合并分支"
        description={`将「${state.displayName}」合并到当前分支「${overview?.currentBranch ?? "HEAD"}」。`}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              取消
            </Button>
            <Button type="button" disabled={submitting} onClick={() => void submitMerge()}>
              {submitting ? "正在合并…" : "开始合并"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id={check1Id}
              checked={mergeNoFf}
              onCheckedChange={(v) => setMergeNoFf(v === true)}
              disabled={submitting}
            />
            <label
              htmlFor={check1Id}
              className="cursor-pointer select-none text-xs text-foreground"
            >
              始终创建合并提交（--no-ff）
            </label>
          </div>
          {error && (
            <p role="alert" className="text-xs leading-relaxed text-destructive">
              {error}
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  // confirm-action
  const submitConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(undefined);
    try {
      await state.onConfirm({ includeUntracked });
      onClose();
    } catch (e) {
      setError(errorText(e, "操作失败，请重试。"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={closeIfIdle}
      size="s"
      title={state.title}
      description={state.description}
      footer={
        <>
          <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
            取消
          </Button>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => void submitConfirm()}
            className={
              state.destructive ? "bg-destructive text-white hover:bg-destructive/90" : undefined
            }
          >
            {submitting ? "执行中…" : state.confirmLabel}
          </Button>
        </>
      }
    >
      {(state.allowUntrackedOption || error) && (
        <div className="flex flex-col gap-3">
          {state.allowUntrackedOption && (
            <div className="flex items-center gap-2">
              <Checkbox
                id={check1Id}
                checked={includeUntracked}
                onCheckedChange={(v) => setIncludeUntracked(v === true)}
                disabled={submitting}
              />
              <label
                htmlFor={check1Id}
                className="cursor-pointer select-none text-xs text-foreground"
              >
                {state.untrackedOptionLabel ?? "同时删除未跟踪的新建文件"}
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs leading-relaxed text-destructive">
              {error}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
