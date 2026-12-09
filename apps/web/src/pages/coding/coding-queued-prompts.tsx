import type { AgentPromptInput } from "@sololab/desktop/api";
import { CornerDownLeft, Loader2, Paperclip, Pencil, RotateCcw, Undo2, X } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import type { QueuedPrompt, QueuedPromptPatch } from "../../lib/coding/agent-queue.ts";
import type {
  ComposerDraftAttachment,
  ComposerDraftEntry,
} from "../../lib/coding/composer-drafts.ts";
import {
  type ComposerInlineToken,
  resolveComposerSubmit,
  sanitizeComposerTokens,
} from "../../lib/coding/composer-tokens.ts";
import {
  extractLocalAttachments,
  stripLocalAttachmentsText,
} from "../../lib/coding/local-attachments.ts";
import { t as translate, useT } from "../../lib/i18n/index.ts";

function attachmentBasename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.split(/[\\/]/).at(-1)?.trim() || path;
}

/** 提取排队消息可供二次编辑的纯文本内容（优先还原草稿快照）。 */
export function extractQueuedPromptEditableText(entry: QueuedPrompt): string {
  if (entry.draft) {
    return entry.draft.text;
  }
  return entry.prompt
    .filter((block): block is Extract<typeof block, { type: "text" }> => block.type === "text")
    .map((block) => stripLocalAttachmentsText(block.text))
    .filter(Boolean)
    .join("\n\n");
}

/** 把排队消息还原成主输入框草稿（文本、内联标签与本地附件）。 */
export function extractQueuedPromptDraft(entry: QueuedPrompt): ComposerDraftEntry {
  if (entry.draft) {
    const tokens = entry.draft.tokens
      ? sanitizeComposerTokens(entry.draft.text, entry.draft.tokens)
      : [];
    return {
      text: entry.draft.text,
      attachments: entry.draft.attachments.map((item) => ({ ...item })),
      ...(tokens.length > 0 ? { tokens } : {}),
    };
  }

  const text = extractQueuedPromptEditableText(entry);
  const rawText = entry.prompt
    .filter((block): block is Extract<typeof block, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  const attachments: ComposerDraftAttachment[] = [];
  const seen = new Set<string>();
  const add = (item: ComposerDraftAttachment) => {
    if (seen.has(item.path)) return;
    seen.add(item.path);
    attachments.push(item);
  };

  for (const item of extractLocalAttachments(rawText)) {
    add({ path: item.path, name: item.name, kind: item.kind });
  }
  for (const block of entry.prompt) {
    if (block.type === "localImage") {
      add({ path: block.path, name: attachmentBasename(block.path), kind: "image" });
    }
  }

  return { text, attachments };
}

/** 提取无法由主输入框本地附件列表表达的兜底非文本块（例如旧的内联 base64 图片）。 */
export function extractQueuedPromptFallbackBlocks(entry: QueuedPrompt): AgentPromptInput[] {
  if (entry.draft) return [];
  return entry.prompt.filter((block) => block.type !== "text" && block.type !== "localImage");
}

/** 统计排队消息携带的文件或图片附件数量。 */
export function countQueuedPromptAttachments(entry: QueuedPrompt): number {
  if (entry.draft) {
    return entry.draft.attachments.length;
  }
  const mediaCount = entry.prompt.filter(
    (block) => block.type === "localImage" || block.type === "image",
  ).length;
  const rawText = entry.prompt
    .filter((block): block is Extract<typeof block, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  return mediaCount + extractLocalAttachments(rawText).length;
}

/** 根据主输入框编辑后的文本、标签和附件重算排队消息补丁；若最终为空则返回 null。 */
export function buildQueuedPromptPatchFromDraft(input: {
  text: string;
  tokens: readonly ComposerInlineToken[];
  attachments: readonly ComposerDraftAttachment[];
  supportsImage: boolean;
  fallbackBlocks?: readonly AgentPromptInput[];
}): QueuedPromptPatch | null {
  const { text, attachments, supportsImage, fallbackBlocks = [] } = input;
  const sanitizedTokens = sanitizeComposerTokens(text, input.tokens);
  // 二次编辑排队消息时不触发本地斜杠命令（如 /new），统一按普通文本与附件发送。
  const resolution = resolveComposerSubmit({
    text,
    tokens: sanitizedTokens,
    attachments,
    supportsImage,
    localCommands: [],
  });

  const draft: ComposerDraftEntry = {
    text,
    attachments: attachments.map((item) => ({ ...item })),
    ...(sanitizedTokens.length > 0 ? { tokens: sanitizedTokens } : {}),
  };

  if (resolution.kind === "empty") {
    if (fallbackBlocks.length === 0) return null;
    return {
      label: translate("coding.token.attachmentFallback"),
      prompt: [...fallbackBlocks],
    };
  }

  if (resolution.kind === "localSlash") {
    const trimmed = text.trim();
    if (!trimmed && fallbackBlocks.length === 0) return null;
    return {
      label: trimmed || translate("coding.token.attachmentFallback"),
      prompt: [...(trimmed ? [{ type: "text" as const, text: trimmed }] : []), ...fallbackBlocks],
      ...(fallbackBlocks.length === 0 ? { draft } : {}),
    };
  }

  return {
    label: resolution.label,
    prompt: [...resolution.blocks, ...fallbackBlocks],
    ...(fallbackBlocks.length === 0 ? { draft } : {}),
  };
}

export interface CodingQueuedPromptsProps {
  entries: QueuedPrompt[];
  /** 当前正在主输入框中编辑的排队消息 ID。 */
  editingId?: string | null;
  onEdit: (entry: QueuedPrompt) => void;
  onCancelEdit: (id: string) => void;
  onSteer: (id: string) => void | Promise<void>;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
}

function StatusBadge({ entry, isEditing }: { entry: QueuedPrompt; isEditing: boolean }) {
  const { t } = useT();
  if (isEditing) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
        {t("coding.queue.badge.editing")}
      </span>
    );
  }
  if (entry.status === "sending") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">
        <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
        {t("coding.queue.badge.sending")}
      </span>
    );
  }
  if (entry.status === "failed") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md bg-destructive/10 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
        {t("coding.queue.badge.failed")}
      </span>
    );
  }
  if (entry.priority === "steer") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
        {t("coding.queue.badge.steering")}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
      {t("coding.queue.badge.waiting")}
    </span>
  );
}

/**
 * 排队消息展示与管理条：点击编辑时把内容放回主输入框修改，列表本身保持紧凑单行。
 */
export function CodingQueuedPrompts({
  entries,
  editingId = null,
  onEdit,
  onCancelEdit,
  onSteer,
  onRemove,
  onRetry,
}: CodingQueuedPromptsProps) {
  const { t } = useT();

  if (entries.length === 0) return null;

  return (
    <section
      aria-label={t("coding.queue.sectionAria")}
      data-slot="coding-queued-prompts"
      className="overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 text-foreground"
    >
      <ul
        aria-label={t("coding.queue.listAria")}
        className="max-h-56 divide-y divide-border/60 overflow-y-auto"
      >
        {entries.map((entry) => {
          const isEditing =
            entry.status !== "sending" && (editingId === entry.id || entry.status === "editing");
          const attachmentCount = countQueuedPromptAttachments(entry);
          const canEdit = !isEditing && (entry.status === "waiting" || entry.status === "failed");
          const canSteer = !isEditing && entry.status === "waiting" && entry.priority !== "steer";
          const isSending = entry.status === "sending";

          return (
            <li
              key={entry.id}
              data-editing={isEditing || undefined}
              className={`flex min-w-0 items-center gap-2 px-3 py-1.5 text-xs transition-colors ${
                isEditing ? "bg-primary/5" : "hover:bg-accent/35"
              }`}
            >
              <StatusBadge entry={entry} isEditing={isEditing} />
              <span className="min-w-0 flex-1 truncate text-foreground" title={entry.label}>
                {entry.label}
              </span>
              {attachmentCount > 0 && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                  title={t("coding.queue.includesAttachments", { count: attachmentCount })}
                >
                  <Paperclip aria-hidden="true" className="size-3" />
                  {attachmentCount}
                </span>
              )}
              <div className="flex shrink-0 items-center gap-0.5">
                {isEditing ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t("coding.queue.cancelEditAria")}
                    title={t("coding.queue.cancelEditTitle")}
                    onClick={() => onCancelEdit(entry.id)}
                  >
                    <Undo2 aria-hidden="true" />
                    {t("coding.queue.cancelEdit")}
                  </Button>
                ) : (
                  <>
                    {entry.status === "failed" && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={t("coding.queue.retryAria")}
                        title={t("coding.queue.retryAria")}
                        onClick={() => onRetry(entry.id)}
                      >
                        <RotateCcw aria-hidden="true" />
                        {t("common.retry")}
                      </Button>
                    )}
                    {canSteer && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={t("coding.queue.steerAria")}
                        title={t("coding.queue.steerTitle")}
                        onClick={() => void onSteer(entry.id)}
                      >
                        <CornerDownLeft aria-hidden="true" />
                        {t("coding.queue.steer")}
                      </Button>
                    )}
                    {canEdit && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={t("coding.queue.editAria")}
                        title={t("coding.queue.editTitle")}
                        onClick={() => onEdit(entry)}
                      >
                        <Pencil aria-hidden="true" />
                        {t("coding.queue.edit")}
                      </Button>
                    )}
                  </>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={t("coding.queue.cancelQueue")}
                  title={t("coding.queue.cancelQueue")}
                  disabled={isSending}
                  onClick={() => onRemove(entry.id)}
                >
                  <X aria-hidden="true" />
                  {isEditing ? t("common.remove") : t("common.cancel")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
