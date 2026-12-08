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
import { useT } from "../../lib/i18n/index.ts";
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
  const { t } = useT();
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
          ? t("git.dialog.startCurrentBranch", { branch: overview.currentBranch })
          : t("git.dialog.startCurrentCommit", { sha: overview?.headShort ?? "HEAD" }),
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
        setError(errorText(e, t("git.dialog.createBranch.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.createBranch.title")}
        description={
          overview?.unborn
            ? t("git.dialog.createBranch.unbornDesc")
            : t("git.dialog.createBranch.desc")
        }
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting
                ? t("git.dialog.createBranch.creating")
                : checkoutAfterCreate
                  ? t("git.dialog.createBranch.createAndSwitch")
                  : t("git.dialog.createBranch.createOnly")}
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
            label={t("git.dialog.createBranch.nameLabel")}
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
              <FieldLabel htmlFor={selectId}>
                {t("git.dialog.createBranch.startPointLabel")}
              </FieldLabel>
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
              {t("git.dialog.createBranch.checkoutAfter")}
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
          ? t("git.dialog.startCurrentBranch", { branch: overview.currentBranch })
          : t("git.dialog.startCurrentCommit", { sha: overview?.headShort ?? "HEAD" }),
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
        setError(t("git.dialog.createWorktree.pathNotAbsolute"));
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
          setError(t("git.dialog.createWorktree.pickExistingError"));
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
        setError(errorText(e, t("git.dialog.createWorktree.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.createWorktree.title")}
        description={t("git.dialog.createWorktree.desc")}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={formId} disabled={submitting || !onCreateWorktree}>
              {submitting
                ? t("git.dialog.createBranch.creating")
                : t("git.dialog.createWorktree.submit")}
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
              {t("git.dialog.createWorktree.modeNew")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={!wtCreateBranch ? "secondary" : "ghost"}
              disabled={submitting || reusableBranches.length === 0}
              title={
                reusableBranches.length === 0
                  ? t("git.dialog.createWorktree.noReusableTitle")
                  : t("git.dialog.createWorktree.reusableTitle")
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
              {t("git.dialog.createWorktree.modeExisting")}
            </Button>
          </div>

          {wtCreateBranch ? (
            <>
              <TextField
                label={t("git.dialog.createWorktree.newBranchLabel")}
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
                  <FieldLabel htmlFor={selectId}>
                    {t("git.dialog.createBranch.startPointLabel")}
                  </FieldLabel>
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
              <FieldLabel htmlFor={selectId}>
                {t("git.dialog.createWorktree.selectBranchLabel")}
              </FieldLabel>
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
              label={t("git.dialog.createWorktree.dirLabel")}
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
                title={t("git.pickWorktreeParentTitle")}
                aria-label={t("git.dialog.createWorktree.pickDirAria")}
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
                {t("git.dialog.createWorktree.openAfter")}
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
        setError(t("git.dialog.renameBranch.sameName"));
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
        setError(errorText(e, t("git.dialog.renameBranch.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.renameBranch.title")}
        description={t("git.dialog.renameBranch.desc", { branch: state.branchName })}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting
                ? t("git.dialog.renameBranch.submitting")
                : t("git.dialog.renameBranch.submit")}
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
            label={t("git.dialog.createWorktree.newBranchLabel")}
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
        const msg = errorText(e, t("git.dialog.deleteBranch.failed"));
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
        title={
          isRemote
            ? t("git.dialog.deleteBranch.remoteTitle")
            : t("git.dialog.deleteBranch.localTitle")
        }
        description={
          isRemote
            ? t("git.dialog.deleteBranch.remoteDesc", { branch: state.branchName })
            : t("git.dialog.deleteBranch.localDesc", { branch: state.branchName })
        }
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void submitDelete()}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {submitting
                ? t("git.dialog.deleteBranch.deleting")
                : isRemote
                  ? t("git.dialog.deleteBranch.remoteTitle")
                  : forceDelete
                    ? t("git.dialog.deleteBranch.forceSubmit")
                    : t("git.dialog.deleteBranch.submit")}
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
                  {t("git.dialog.deleteBranch.forceCheckbox")}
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
                    {t("git.dialog.deleteBranch.alsoRemoteCheckbox", { upstream: state.upstream })}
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
        setError(t("git.dialog.createTag.emptyName"));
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
        setError(errorText(e, t("git.dialog.createTag.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.createTag.title")}
        description={
          state.targetLabel
            ? t("git.dialog.createTag.targetDesc", { target: state.targetLabel })
            : t("git.dialog.createTag.headDesc")
        }
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting
                ? t("git.dialog.createBranch.creating")
                : t("git.dialog.createTag.submit")}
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
            label={t("git.dialog.createTag.nameLabel")}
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
            <FieldLabel htmlFor={noteId}>{t("git.dialog.createTag.messageLabel")}</FieldLabel>
            <Textarea
              id={noteId}
              value={tagMessage}
              onChange={(e) => setTagMessage(e.target.value)}
              placeholder={t("git.dialog.createTag.messagePlaceholder")}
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
                {t("git.dialog.createTag.pushAfter")}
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
        setError(errorText(e, t("git.dialog.deleteTag.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.deleteTag.title")}
        description={t("git.dialog.deleteTag.desc", { tag: state.tagName })}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void submitDeleteTag()}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {submitting ? t("git.dialog.deleteBranch.deleting") : t("git.dialog.deleteTag.title")}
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
                {t("git.dialog.deleteTag.alsoRemoteCheckbox", { tag: state.tagName })}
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
        setError(errorText(e, t("git.dialog.stashSave.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.stashSave.title")}
        description={t("git.dialog.stashSave.desc")}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting ? t("git.dialog.stashSave.submitting") : t("git.dialog.stashSave.submit")}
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
            label={t("git.dialog.stashSave.noteLabel")}
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (error) setError(undefined);
            }}
            placeholder={t("git.dialog.stashSave.notePlaceholder")}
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
              {t("git.dialog.stashSave.includeUntracked")}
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
        setError(errorText(e, t("git.dialog.stashBranch.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.stashBranch.title")}
        description={t("git.dialog.stashBranch.desc", {
          ref: state.stashRef,
          message: state.stashMessage ?? t("git.dialog.stashBranch.fallbackStashName"),
        })}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={formId} disabled={submitting}>
              {submitting
                ? t("git.dialog.createBranch.creating")
                : t("git.dialog.stashBranch.submit")}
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
            label={t("git.dialog.createWorktree.newBranchLabel")}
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
        title: t("git.dialog.reset.softTitle"),
        hint: t("git.dialog.reset.softHint"),
      },
      {
        value: "mixed",
        title: t("git.dialog.reset.mixedTitle"),
        hint: t("git.dialog.reset.mixedHint"),
      },
      {
        value: "hard",
        title: t("git.dialog.reset.hardTitle"),
        hint: t("git.dialog.reset.hardHint"),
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
        setError(errorText(e, t("git.dialog.reset.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.reset.title")}
        description={t("git.dialog.reset.desc", {
          shortSha: state.shortSha,
          subject: state.subject,
        })}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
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
              {submitting
                ? t("git.dialog.reset.submitting")
                : resetMode === "hard"
                  ? t("git.dialog.reset.hardSubmit")
                  : t("git.dialog.reset.submit")}
            </Button>
          </>
        }
      >
        <div
          className="flex flex-col gap-2"
          role="radiogroup"
          aria-label={t("git.dialog.reset.modeAria")}
        >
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
        setError(errorText(e, t("git.dialog.merge.failed")));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <Dialog
        open
        onOpenChange={closeIfIdle}
        size="s"
        title={t("git.dialog.merge.title")}
        description={t("git.dialog.merge.desc", {
          source: state.displayName,
          target: overview?.currentBranch ?? "HEAD",
        })}
        footer={
          <>
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="button" disabled={submitting} onClick={() => void submitMerge()}>
              {submitting ? t("git.dialog.merge.submitting") : t("git.dialog.merge.submit")}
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
              {t("git.dialog.merge.noFf")}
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
      setError(errorText(e, t("git.dialog.confirm.failed")));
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
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => void submitConfirm()}
            className={
              state.destructive ? "bg-destructive text-white hover:bg-destructive/90" : undefined
            }
          >
            {submitting ? t("git.dialog.confirm.submitting") : state.confirmLabel}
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
                {state.untrackedOptionLabel ?? t("git.dialog.discardAll.untrackedLabel")}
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
