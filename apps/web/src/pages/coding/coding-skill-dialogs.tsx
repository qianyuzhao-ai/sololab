import {
  isValidSkillSlug,
  type SkillCreateInput,
  type SkillDetail,
  type SkillEntry,
  type SkillImportInput,
  type SkillImportInspectResult,
  type SkillScope,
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
import { projectName } from "./project-picker.tsx";

const DEFAULT_SKILL_BODY_TEMPLATE = `## 适用场景

当需要处理这类任务时使用本 Skill。

## 执行步骤

1. 先检查上下文与相关文件。
2. 按约定执行并验证结果。`;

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

function SkillScopeToggle({
  label,
  scope,
  projectPath,
  onScopeChange,
}: {
  label: string;
  scope: SkillScope;
  projectPath?: string;
  onScopeChange: (scope: SkillScope) => void;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <ToggleGroup
        type="single"
        variant="outline"
        value={scope}
        onValueChange={(value) => {
          if (value === "global" || value === "project") {
            if (value === "project" && !projectPath) return;
            onScopeChange(value);
          }
        }}
        className="w-full"
      >
        <ToggleGroupItem value="global" className="flex-1 text-xs">
          全局（~/.agents/skills）
        </ToggleGroupItem>
        <ToggleGroupItem value="project" disabled={!projectPath} className="flex-1 text-xs">
          {projectPath
            ? `项目（${projectName(projectPath)}/.agents/skills）`
            : "项目（需先选项目）"}
        </ToggleGroupItem>
      </ToggleGroup>
    </Field>
  );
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
            <span>{detail?.name ?? "Skill 详情"}</span>
            {detail && (
              <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                {detail.scope === "project" ? "项目" : "全局"}
              </Badge>
            )}
            {detail?.isSymlink && (
              <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px] font-normal">
                <Link2 aria-hidden="true" className="size-3" /> 软链
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription className={detail?.description ? undefined : "sr-only"}>
            {detail?.description || "查看 Skill 的说明文档与附属文件（只读）"}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Spinner aria-hidden="true" /> 正在读取 SKILL.md…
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
                aria-label="复制 SKILL.md 路径"
                title="复制路径"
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
                    附属文件（{detail.extraFiles.length}
                    {detail.extraFilesTruncated ? "+" : ""}）
                  </span>
                  {onRevealPath && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => onRevealPath(detail.dirPath)}
                    >
                      打开目录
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
                            aria-label={`在 Finder 中显示 ${file.relativePath}`}
                            title="在 Finder 中显示"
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
                    目录文件较多，仅展示前 {detail.extraFiles.length} 项；请在 Finder 中查看全部。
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
                  <ToggleGroupItem value="rendered">渲染预览</ToggleGroupItem>
                  <ToggleGroupItem value="raw">SKILL.md 原文</ToggleGroupItem>
                </ToggleGroup>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => copy("raw", detail.rawContent)}
                >
                  {copiedKey === "raw" ? (
                    <>
                      <Check aria-hidden="true" /> 已复制原文
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" /> 复制原文
                    </>
                  )}
                </Button>
              </div>

              {viewMode === "rendered" ? (
                <div className="max-h-96 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3.5 text-sm leading-relaxed">
                  {detail.body.trim() ? (
                    <Markdown text={detail.body} />
                  ) : (
                    <p className="m-0 text-xs text-muted-foreground">该 SKILL.md 暂无正文内容。</p>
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
              <FolderOpen aria-hidden="true" /> 在 Finder 中打开
            </Button>
          )}
          <Button type="button" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}

/** 新建 Skill 弹窗：在 `~/.agents/skills/` 或 `<project>/.agents/skills/` 生成标准 `SKILL.md`。 */
export function CreateSkillDialog({
  open,
  onOpenChange,
  defaultScope,
  projectPath,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultScope: SkillScope;
  projectPath?: string;
  onCreate: (input: SkillCreateInput) => Promise<void>;
}) {
  const formId = useId();
  const bodyId = useId();
  const [scope, setScope] = useState<SkillScope>(defaultScope);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState(DEFAULT_SKILL_BODY_TEMPLATE);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setScope(defaultScope === "project" && projectPath ? "project" : "global");
    setSlug("");
    setName("");
    setDescription("");
    setBody(DEFAULT_SKILL_BODY_TEMPLATE);
    setSubmitting(false);
    setError("");
  }, [defaultScope, open, projectPath]);

  const trimmedSlug = slug.trim();
  const slugInvalid = trimmedSlug.length > 0 && !isValidSkillSlug(trimmedSlug);
  const destinationBase =
    scope === "project" && projectPath ? `${projectPath}/.agents/skills` : "~/.agents/skills";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isValidSkillSlug(trimmedSlug)) {
      setError("目录名须以小写字母或数字开头，仅支持小写字母、数字、- 和 _");
      return;
    }
    if (!description.trim()) {
      setError("请填写一句触发说明（description）");
      return;
    }
    if (!body.trim()) {
      setError("请填写 Skill 指令正文");
      return;
    }
    if (scope === "project" && !projectPath) {
      setError("请先在左侧选择一个项目");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await onCreate({
        scope,
        ...(scope === "project" && projectPath ? { projectPath } : {}),
        slug: trimmedSlug,
        ...(name.trim() ? { name: name.trim() } : {}),
        description: description.trim(),
        body: body.trim(),
      });
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "新建 Skill 失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="m"
      title="新建 Skill"
      description="按 Agent Skills 标准生成 SKILL.md，其他兼容 .agents/skills 的 CLI 也可直接读取。"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="submit" form={formId} disabled={submitting}>
            {submitting ? "创建中…" : "创建 Skill"}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
        <SkillScopeToggle
          label="保存位置"
          scope={scope}
          projectPath={projectPath}
          onScopeChange={setScope}
        />

        <TextField
          label="目录名（slug）"
          required
          placeholder="如 code-review-checklist"
          helper={`将保存为 ${destinationBase}/${trimmedSlug || "<dir-name>"}/SKILL.md`}
          error={
            slugInvalid
              ? "仅支持小写字母、数字、连字符 - 与下划线 _，且须以字母或数字开头"
              : undefined
          }
          value={slug}
          onChange={(event) => {
            setSlug(event.target.value);
            setError("");
          }}
        />

        <TextField
          label="显示名称（可选）"
          placeholder="默认与目录名一致"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError("");
          }}
        />

        <TextField
          label="触发说明（description）"
          required
          placeholder="简短说明什么时候使用该 Skill，Agent 会根据这段摘要决定是否按需加载"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
            setError("");
          }}
        />

        <Field>
          <FieldLabel htmlFor={bodyId}>指令正文（Markdown）</FieldLabel>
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
          <FieldDescription>
            创建后可在详情弹窗预览效果，或直接用外部编辑器打开修改。
          </FieldDescription>
        </Field>

        {error && <FieldError>{error}</FieldError>}
      </form>
    </Dialog>
  );
}

/** 从本地文件夹（或 .md 文件）导入 Skill 到 `.agents/skills/`。 */
export function ImportSkillDialog({
  open,
  onOpenChange,
  defaultScope,
  projectPath,
  onPickSource,
  onInspectSource,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultScope: SkillScope;
  projectPath?: string;
  onPickSource?: () => Promise<string | null>;
  onInspectSource?: (sourcePath: string) => Promise<SkillImportInspectResult>;
  onImport: (input: SkillImportInput) => Promise<void>;
}) {
  const pathInputId = useId();
  const overwriteId = useId();
  const [scope, setScope] = useState<SkillScope>(defaultScope);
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
    setScope(defaultScope === "project" && projectPath ? "project" : "global");
    setSourcePath("");
    setInspectResult(null);
    setInspecting(false);
    setSlug("");
    setOverwrite(false);
    setSubmitting(false);
    setError("");
  }, [defaultScope, open, projectPath]);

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
        error: reason instanceof Error ? reason.message : "检查源路径失败",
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
  const destinationBase =
    scope === "project" && projectPath ? `${projectPath}/.agents/skills` : "~/.agents/skills";

  const handleImport = async () => {
    const trimmedSource = sourcePath.trim();
    if (!trimmedSource) {
      setError("请先选择包含 SKILL.md 的本地文件夹");
      return;
    }
    if (inspectResult && !inspectResult.valid) {
      setError(inspectResult.error);
      return;
    }
    if (!isValidSkillSlug(trimmedSlug)) {
      setError("目标目录名须以小写字母或数字开头，仅支持小写字母、数字、- 和 _");
      return;
    }
    if (scope === "project" && !projectPath) {
      setError("请先在左侧选择一个项目");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await onImport({
        sourcePath: trimmedSource,
        scope,
        ...(scope === "project" && projectPath ? { projectPath } : {}),
        slug: trimmedSlug,
        overwrite,
      });
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "导入 Skill 失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="m"
      title="导入 Skill"
      description="从本地文件夹导入包含 SKILL.md 的 Skill（会一并复制其中的脚本与参考文件）。"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="button"
            disabled={submitting || inspecting || !inspectResult?.valid}
            onClick={() => void handleImport()}
          >
            {submitting ? "导入中…" : "确认导入"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SkillScopeToggle
          label="导入到"
          scope={scope}
          projectPath={projectPath}
          onScopeChange={setScope}
        />

        <Field>
          <FieldLabel htmlFor={pathInputId}>源文件夹路径</FieldLabel>
          <div className="flex items-center gap-2">
            <Input
              id={pathInputId}
              placeholder="点击右侧选择文件夹，或粘贴绝对路径…"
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
              <FolderOpen aria-hidden="true" /> 选择文件夹
            </Button>
          </div>
        </Field>

        {inspecting && (
          <p role="status" className="m-0 flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner aria-hidden="true" /> 正在解析 SKILL.md…
          </p>
        )}

        {inspectResult &&
          (inspectResult.valid ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{inspectResult.name}</span>
                {inspectResult.extraFileCount > 0 && (
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">
                    含 {inspectResult.extraFileCount} 个附属文件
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
          label="目标目录名（slug）"
          placeholder="如 imported-skill"
          helper={`将复制到 ${destinationBase}/${trimmedSlug || "<dir-name>"}/`}
          error={
            slugInvalid
              ? "仅支持小写字母、数字、连字符 - 与下划线 _，且须以字母或数字开头"
              : undefined
          }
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
          <span>若存在同名 Skill 目录则覆盖</span>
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
  return (
    <AlertDialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {target?.isSymlink ? "移除 Skill 软链接？" : "删除 Skill？"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {target?.isSymlink ? (
              <>
                将会移除「{target.name}」的符号链接（
                <span className="font-mono">{target.dirPath}</span>
                ），不会删除原目标目录中的文件。
              </>
            ) : (
              <>
                将会永久删除「{target?.name}」所在目录（
                <span className="font-mono">{target?.dirPath}</span>）及其中的 SKILL.md
                与所有附属文件，此操作无法撤销。
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() => target && onConfirm(target)}
          >
            {target?.isSymlink ? "移除软链" : "删除"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
