import {
  isValidSkillSlug,
  type SkillCreateInput,
  type SkillDetail,
  type SkillEntry,
  type SkillImportInput,
  type SkillImportInspectResult,
} from "@sololab/desktop/api";
import { Check, Copy, FileText, FolderOpen, Link2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { Markdown } from "../../components/markdown.tsx";
import { TextField } from "../../components/text-field.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  Dialog as DialogRoot,
  DialogTitle,
} from "../../components/ui/dialog.tsx";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { t as translateGlobal, useT } from "../../lib/i18n/index.ts";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function joinSkillPath(baseDir: string, relativePath: string): string {
  const cleanBase = baseDir.replace(/\/+$/, "");
  return `${cleanBase}/${relativePath}`;
}

function useCopyText() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copy = (key: string, value: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopiedKey(key);
        setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
        }, 1500);
      })
      .catch(() => {});
  };
  return { copiedKey, copy };
}

/** Skill 只读详情弹窗（预览 SKILL.md 渲染/原文与附属文件，不提供在线编辑）。 */
export function SkillDetailDialog({
  open,
  onOpenChange,
  detail,
  loading = false,
  error = "",
  onRevealPath,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail?: SkillDetail;
  loading?: boolean;
  error?: string;
  onRevealPath?: (targetPath: string) => void;
}) {
  const { t } = useT();
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const { copiedKey, copy } = useCopyText();

  useEffect(() => {
    if (open) setViewMode("rendered");
  }, [open]);

  const extraFrontmatter = detail
    ? Object.entries(detail.frontmatter).filter(
        ([key, value]) => key !== "name" && key !== "description" && value.trim().length > 0,
      )
    : [];

  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>{detail?.name ?? t("plugins.skillDialog.detailTitleFallback")}</span>
            {detail?.isSymlink && (
              <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px] font-normal">
                <Link2 aria-hidden="true" className="size-3" /> {t("plugins.skills.badgeSymlink")}
              </Badge>
            )}
            {detail && (detail.indexTokens !== undefined || detail.fullTokens !== undefined) && (
              <Badge
                variant="secondary"
                className="px-1.5 py-0 font-mono text-[10px] font-normal text-muted-foreground"
              >
                {t("plugins.skillDialog.detailTokensBadge", {
                  index: detail.indexTokens ?? 0,
                  full: detail.fullTokens ?? 0,
                })}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription className={detail?.description ? undefined : "sr-only"}>
            {detail?.description || t("plugins.skillDialog.detailDescFallback")}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Spinner aria-hidden="true" /> {t("plugins.skillDialog.loadingFile")}
          </p>
        ) : error ? (
          <p role="alert" className="m-0 py-4 text-sm text-destructive">
            {error}
          </p>
        ) : detail ? (
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2">
              <FileText aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <code
                data-selectable
                title={detail.skillFilePath}
                className="min-w-0 flex-1 truncate font-mono text-xs text-foreground"
              >
                {detail.skillFilePath}
              </code>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("plugins.skillDialog.copySkillPathAria")}
                title={t("plugins.skills.actionCopyPath")}
                onClick={() => copy("path", detail.skillFilePath)}
              >
                {copiedKey === "path" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              </Button>
              {onRevealPath && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onRevealPath(detail.skillFilePath)}
                >
                  <FolderOpen aria-hidden="true" /> Finder
                </Button>
              )}
            </div>

            {extraFrontmatter.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {extraFrontmatter.map(([key, value]) => (
                  <Badge
                    key={key}
                    variant="secondary"
                    className="font-mono text-[11px] font-normal"
                  >
                    {key}: {value}
                  </Badge>
                ))}
              </div>
            )}

            {detail.extraFiles.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/25 p-3">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  <span>
                    {t("plugins.skillDialog.extraFilesHeading", {
                      count: detail.extraFiles.length,
                      plus: detail.extraFilesTruncated ? "+" : "",
                    })}
                  </span>
                  {onRevealPath && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => onRevealPath(detail.dirPath)}
                    >
                      {t("plugins.skills.openDir")}
                    </Button>
                  )}
                </div>
                <ul className="flex max-h-36 flex-col gap-1 overflow-y-auto text-xs">
                  {detail.extraFiles.map((file) => {
                    const fullPath = joinSkillPath(detail.dirPath, file.relativePath);
                    return (
                      <li
                        key={file.relativePath}
                        className="flex items-center justify-between gap-2 rounded px-1.5 py-0.5 hover:bg-muted/60"
                      >
                        <code data-selectable className="min-w-0 flex-1 truncate font-mono">
                          {file.relativePath}
                        </code>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {formatFileSize(file.size)}
                        </span>
                        {onRevealPath && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("plugins.skillDialog.revealFileAria", {
                              path: file.relativePath,
                            })}
                            title={t("plugins.skills.actionReveal")}
                            onClick={() => onRevealPath(fullPath)}
                          >
                            <FolderOpen aria-hidden="true" />
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {detail.extraFilesTruncated && (
                  <p className="m-0 text-[11px] text-muted-foreground">
                    {t("plugins.skillDialog.extraFilesTruncated", {
                      count: detail.extraFiles.length,
                    })}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={viewMode}
                  onValueChange={(value) => {
                    if (value === "rendered" || value === "raw") setViewMode(value);
                  }}
                >
                  <ToggleGroupItem value="rendered">
                    {t("plugins.skillDialog.viewRendered")}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="raw">{t("plugins.skillDialog.viewRaw")}</ToggleGroupItem>
                </ToggleGroup>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => copy("raw", detail.rawContent)}
                >
                  {copiedKey === "raw" ? (
                    <>
                      <Check aria-hidden="true" /> {t("plugins.skillDialog.copiedRaw")}
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" /> {t("plugins.skillDialog.copyRaw")}
                    </>
                  )}
                </Button>
              </div>

              {viewMode === "rendered" ? (
                <div className="max-h-96 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3.5 text-sm leading-relaxed">
                  {detail.body.trim() ? (
                    <Markdown text={detail.body} />
                  ) : (
                    <p className="m-0 text-xs text-muted-foreground">
                      {t("plugins.skillDialog.emptyBody")}
                    </p>
                  )}
                </div>
              ) : (
                <pre
                  data-selectable
                  className="m-0 max-h-96 overflow-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
                >
                  {detail.rawContent}
                </pre>
              )}
            </div>
          </div>
        ) : null}

        <DialogFooter>
          {detail && onRevealPath && (
            <Button type="button" variant="outline" onClick={() => onRevealPath(detail.dirPath)}>
              <FolderOpen aria-hidden="true" /> {t("plugins.skillDialog.openInFinder")}
            </Button>
          )}
          <Button type="button" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}

/** 新建 Skill 弹窗：在全局 `~/.agents/skills/` 生成标准 `SKILL.md`。 */
export function CreateSkillDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: SkillCreateInput) => Promise<void>;
}) {
  const { t } = useT();
  const formId = useId();
  const bodyId = useId();
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState(() => translateGlobal("plugins.skillDialog.defaultBody"));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSlug("");
    setName("");
    setDescription("");
    setBody(translateGlobal("plugins.skillDialog.defaultBody"));
    setSubmitting(false);
    setError("");
  }, [open]);

  const trimmedSlug = slug.trim();
  const slugInvalid = trimmedSlug.length > 0 && !isValidSkillSlug(trimmedSlug);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isValidSkillSlug(trimmedSlug)) {
      setError(t("plugins.skillDialog.slugErr"));
      return;
    }
    if (!description.trim()) {
      setError(t("plugins.skillDialog.descErr"));
      return;
    }
    if (!body.trim()) {
      setError(t("plugins.skillDialog.bodyErr"));
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await onCreate({
        slug: trimmedSlug,
        ...(name.trim() ? { name: name.trim() } : {}),
        description: description.trim(),
        body: body.trim(),
      });
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("plugins.skillDialog.createFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="m"
      title={t("plugins.skillDialog.createTitle")}
      description={t("plugins.skillDialog.createDesc")}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={formId} disabled={submitting}>
            {submitting ? t("plugins.skillDialog.creating") : t("plugins.skillDialog.createSubmit")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
        <TextField
          label={t("plugins.skillDialog.slugLabel")}
          required
          placeholder={t("plugins.skillDialog.slugPlaceholder")}
          helper={t("plugins.skillDialog.slugHelper", { slug: trimmedSlug || "<dir-name>" })}
          error={slugInvalid ? t("plugins.skillDialog.slugInvalid") : undefined}
          value={slug}
          onChange={(event) => {
            setSlug(event.target.value);
            setError("");
          }}
        />

        <TextField
          label={t("plugins.skillDialog.nameLabel")}
          placeholder={t("plugins.skillDialog.namePlaceholder")}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError("");
          }}
        />

        <TextField
          label={t("plugins.skillDialog.descLabel")}
          required
          placeholder={t("plugins.skillDialog.descPlaceholder")}
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
            setError("");
          }}
        />

        <Field>
          <FieldLabel htmlFor={bodyId}>{t("plugins.skillDialog.bodyLabel")}</FieldLabel>
          <Textarea
            id={bodyId}
            rows={8}
            className="font-mono text-xs leading-relaxed"
            value={body}
            onChange={(event) => {
              setBody(event.target.value);
              setError("");
            }}
          />
          <FieldDescription>{t("plugins.skillDialog.bodyHelper")}</FieldDescription>
        </Field>

        {error && <FieldError>{error}</FieldError>}
      </form>
    </Dialog>
  );
}

/** 从本地文件夹（或 .md 文件）导入全局 Skill 到 `~/.agents/skills/`。 */
export function ImportSkillDialog({
  open,
  onOpenChange,
  onPickSource,
  onInspectSource,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPickSource?: () => Promise<string | null>;
  onInspectSource?: (sourcePath: string) => Promise<SkillImportInspectResult>;
  onImport: (input: SkillImportInput) => Promise<void>;
}) {
  const { t } = useT();
  const pathInputId = useId();
  const overwriteId = useId();
  const [sourcePath, setSourcePath] = useState("");
  const [inspectResult, setInspectResult] = useState<SkillImportInspectResult | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [slug, setSlug] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const inspectedPathRef = useRef("");

  useEffect(() => {
    if (!open) return;
    inspectedPathRef.current = "";
    setSourcePath("");
    setInspectResult(null);
    setInspecting(false);
    setSlug("");
    setOverwrite(false);
    setSubmitting(false);
    setError("");
  }, [open]);

  const runInspect = async (candidatePath: string) => {
    const trimmed = candidatePath.trim();
    inspectedPathRef.current = trimmed;
    if (!trimmed || !onInspectSource) {
      setInspectResult(null);
      return;
    }
    setInspecting(true);
    setError("");
    try {
      const result = await onInspectSource(trimmed);
      setInspectResult(result);
      if (result.valid) {
        setSlug(result.suggestedSlug);
      }
    } catch (reason) {
      setInspectResult({
        valid: false,
        error: reason instanceof Error ? reason.message : t("plugins.skillDialog.inspectFailed"),
      });
    } finally {
      setInspecting(false);
    }
  };

  useEffect(() => {
    if (!open || !onInspectSource) return;
    const trimmed = sourcePath.trim();
    if (!trimmed || trimmed === inspectedPathRef.current) return;
    const timer = setTimeout(() => {
      void runInspect(trimmed);
    }, 220);
    return () => clearTimeout(timer);
  });

  const handlePickFolder = async () => {
    if (!onPickSource) return;
    const picked = await onPickSource();
    if (!picked) return;
    setSourcePath(picked);
    await runInspect(picked);
  };

  const trimmedSlug = slug.trim();
  const slugInvalid = trimmedSlug.length > 0 && !isValidSkillSlug(trimmedSlug);

  const handleImport = async () => {
    const trimmedSource = sourcePath.trim();
    if (!trimmedSource) {
      setError(t("plugins.skillDialog.pickSourceErr"));
      return;
    }
    if (inspectResult && !inspectResult.valid) {
      setError(inspectResult.error);
      return;
    }
    if (!isValidSkillSlug(trimmedSlug)) {
      setError(t("plugins.skillDialog.targetSlugErr"));
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await onImport({
        sourcePath: trimmedSource,
        slug: trimmedSlug,
        overwrite,
      });
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("plugins.skillDialog.importFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="m"
      title={t("plugins.skillDialog.importTitle")}
      description={t("plugins.skillDialog.importDesc")}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={submitting || inspecting || !inspectResult?.valid}
            onClick={() => void handleImport()}
          >
            {submitting ? t("plugins.extDialog.importing") : t("plugins.skillDialog.confirmImport")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor={pathInputId}>{t("plugins.skillDialog.sourcePathLabel")}</FieldLabel>
          <div className="flex items-center gap-2">
            <Input
              id={pathInputId}
              placeholder={t("plugins.skillDialog.sourcePathPlaceholder")}
              className="font-mono text-xs"
              value={sourcePath}
              onChange={(event) => {
                setSourcePath(event.target.value);
                setInspectResult(null);
                setError("");
              }}
              onBlur={() => void runInspect(sourcePath)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!onPickSource}
              onClick={() => void handlePickFolder()}
            >
              <FolderOpen aria-hidden="true" /> {t("plugins.skillDialog.pickFolder")}
            </Button>
          </div>
        </Field>

        {inspecting && (
          <p role="status" className="m-0 flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner aria-hidden="true" /> {t("plugins.skillDialog.inspecting")}
          </p>
        )}

        {inspectResult &&
          (inspectResult.valid ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{inspectResult.name}</span>
                {inspectResult.extraFileCount > 0 && (
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                    {t("plugins.skills.extraFilesTitle", { count: inspectResult.extraFileCount })}
                  </Badge>
                )}
              </div>
              {inspectResult.description && (
                <p className="m-0 line-clamp-2 text-muted-foreground">
                  {inspectResult.description}
                </p>
              )}
            </div>
          ) : (
            <p role="alert" className="m-0 text-xs text-destructive">
              {inspectResult.error}
            </p>
          ))}

        <TextField
          label={t("plugins.skillDialog.targetSlugLabel")}
          placeholder={t("plugins.skillDialog.targetSlugPlaceholder")}
          helper={t("plugins.skillDialog.targetSlugHelper", { slug: trimmedSlug || "<dir-name>" })}
          error={slugInvalid ? t("plugins.skillDialog.slugInvalid") : undefined}
          value={slug}
          onChange={(event) => {
            setSlug(event.target.value);
            setError("");
          }}
        />

        <label htmlFor={overwriteId} className="flex cursor-pointer items-center gap-2 text-xs">
          <Checkbox
            id={overwriteId}
            checked={overwrite}
            onCheckedChange={(checked) => setOverwrite(checked === true)}
          />
          <span>{t("plugins.skillDialog.overwrite")}</span>
        </label>

        {error && <FieldError>{error}</FieldError>}
      </div>
    </Dialog>
  );
}

/** 删除 Skill 确认弹窗（区分符号链接与真实目录）。 */
export function RemoveSkillDialog({
  target,
  onOpenChange,
  onConfirm,
}: {
  target?: SkillEntry;
  onOpenChange: (open: boolean) => void;
  onConfirm: (skill: SkillEntry) => void;
}) {
  const { t } = useT();
  return (
    <AlertDialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {target?.isSymlink
              ? t("plugins.skillDialog.removeSymlinkTitle")
              : t("plugins.skillDialog.removeTitle")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {target?.isSymlink ? (
              <>
                {t("plugins.skillDialog.removeSymlinkDescPrefix", { name: target.name })}
                <span className="font-mono">{target.dirPath}</span>
                {t("plugins.skillDialog.removeSymlinkDescSuffix")}
              </>
            ) : (
              <>
                {t("plugins.skillDialog.removeDirDescPrefix", { name: target?.name ?? "" })}
                <span className="font-mono">{target?.dirPath}</span>
                {t("plugins.skillDialog.removeDirDescSuffix")}
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() => target && onConfirm(target)}
          >
            {target?.isSymlink ? t("plugins.skills.actionRemoveSymlink") : t("common.delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
