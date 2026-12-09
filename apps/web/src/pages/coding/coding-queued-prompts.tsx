import { CornerDownLeft, Loader2, Paperclip, Pencil, RotateCcw, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import type { QueuedPrompt, QueuedPromptPatch } from "../../lib/coding/agent-queue.ts";
import {
  remapComposerTokensForTextEdit,
  resolveComposerSubmit,
} from "../../lib/coding/composer-tokens.ts";
import {
  extractLocalAttachments,
  formatLocalAttachmentsPromptBlock,
  stripLocalAttachmentsText,
} from "../../lib/coding/local-attachments.ts";
import { t as translate, useT } from "../../lib/i18n/index.ts";
import { isImeKey } from "../../lib/preferences.ts";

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

/** 根据编辑后的文本重算排队消息提交载荷；若编辑后内容为空则返回 null。 */
export function buildUpdatedQueuedPrompt(
  entry: QueuedPrompt,
  nextText: string,
  supportsImage: boolean,
): QueuedPromptPatch | null {
  if (entry.draft) {
    const prevTokens = entry.draft.tokens ?? [];
    const nextTokens = remapComposerTokensForTextEdit(entry.draft.text, prevTokens, nextText);
    // 二次编辑排队消息时不触发本地斜杠命令（如 /new），统一按普通文本与原附件发送。
    const resolution = resolveComposerSubmit({
      text: nextText,
      tokens: nextTokens,
      attachments: entry.draft.attachments,
      supportsImage,
      localCommands: [],
    });
    if (resolution.kind === "empty") return null;

    const draft = {
      text: nextText,
      attachments: entry.draft.attachments,
      ...(nextTokens.length > 0 ? { tokens: nextTokens } : {}),
    };

    if (resolution.kind === "localSlash") {
      const trimmed = nextText.trim();
      if (!trimmed) return null;
      return {
        label: trimmed,
        prompt: [{ type: "text", text: trimmed }],
        draft,
      };
    }

    return {
      label: resolution.label,
      prompt: resolution.blocks,
      draft,
    };
  }

  const trimmed = nextText.trim();
  const nonTextBlocks = entry.prompt.filter((block) => block.type !== "text");
  const rawText = entry.prompt
    .filter((block): block is Extract<typeof block, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  const localAttachments = extractLocalAttachments(rawText);
  if (!trimmed && nonTextBlocks.length === 0 && localAttachments.length === 0) {
    return null;
  }
  const prompt = [
    ...(trimmed ? [{ type: "text" as const, text: trimmed }] : []),
    ...(localAttachments.length > 0
      ? [{ type: "text" as const, text: formatLocalAttachmentsPromptBlock(localAttachments) }]
      : []),
    ...nonTextBlocks,
  ];
  const firstLocalImage = nonTextBlocks.find(
    (block): block is { type: "localImage"; path: string } => block.type === "localImage",
  );
  const fallbackLabel =
    localAttachments[0]?.name ||
    firstLocalImage?.path.split("/").pop() ||
    translate("coding.token.attachmentFallback");
  return {
    label: trimmed || fallbackLabel,
    prompt,
  };
}

type LocalEditState = {
  id: string;
  text: string;
  sawEditingStatus: boolean;
};

export interface CodingQueuedPromptsProps {
  entries: QueuedPrompt[];
  supportsImage: boolean;
  onStartEdit: (id: string) => boolean;
  onSaveEdit: (id: string, patch: QueuedPromptPatch) => boolean;
  onCancelEdit: (id: string) => void;
  onSteer: (id: string, patch?: QueuedPromptPatch) => void | Promise<void>;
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
 * 排队消息展示与管理卡片：支持二次编辑、立即插话与取消排队。
 */
export function CodingQueuedPrompts({
  entries,
  supportsImage,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onSteer,
  onRemove,
  onRetry,
}: CodingQueuedPromptsProps) {
  const { t } = useT();
  const [editing, setEditing] = useState<LocalEditState | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editing?.id ?? null;
  const onCancelEditRef = useRef(onCancelEdit);
  onCancelEditRef.current = onCancelEdit;

  useEffect(() => {
    return () => {
      if (editingIdRef.current) {
        onCancelEditRef.current(editingIdRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setEditing((current) => {
      if (!current) return null;
      const target = entries.find((item) => item.id === current.id);
      if (!target || target.status === "sending") return null;
      if (target.status === "editing") {
        return current.sawEditingStatus ? current : { ...current, sawEditingStatus: true };
      }
      if (current.sawEditingStatus) return null;
      return current;
    });
  }, [entries]);

  const activeEditId = editing?.id ?? null;
  useEffect(() => {
    if (!activeEditId) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const length = el.value.length;
    el.setSelectionRange(length, length);
  }, [activeEditId]);

  if (entries.length === 0) return null;

  function clearLocalEdit() {
    editingIdRef.current = null;
    setEditing(null);
  }

  function beginEdit(entry: QueuedPrompt) {
    if (entry.status !== "waiting" && entry.status !== "failed") return;
    if (editing && editing.id !== entry.id) {
      onCancelEdit(editing.id);
    }
    const ok = onStartEdit(entry.id);
    if (!ok) return;
    const initialText = extractQueuedPromptEditableText(entry);
    editingIdRef.current = entry.id;
    setEditing({
      id: entry.id,
      text: initialText,
      sawEditingStatus: false,
    });
  }

  function cancelLocalEdit(id: string) {
    clearLocalEdit();
    onCancelEdit(id);
  }

  function handleSave(entry: QueuedPrompt) {
    if (!editing || editing.id !== entry.id) return;
    const patch = buildUpdatedQueuedPrompt(entry, editing.text, supportsImage);
    if (!patch) return;
    const ok = onSaveEdit(entry.id, patch);
    if (ok) {
      clearLocalEdit();
    }
  }

  function handleSaveAndSteer(entry: QueuedPrompt) {
    if (!editing || editing.id !== entry.id) return;
    const patch = buildUpdatedQueuedPrompt(entry, editing.text, supportsImage);
    if (!patch) return;
    clearLocalEdit();
    void onSteer(entry.id, patch);
  }

  function handleRemove(id: string) {
    if (editing?.id === id) {
      clearLocalEdit();
    }
    onRemove(id);
  }

  function handleEditKeyDown(event: KeyboardEvent<HTMLTextAreaElement>, entry: QueuedPrompt) {
    if (isImeKey(event.nativeEvent)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancelLocalEdit(entry.id);
      return;
    }
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      event.preventDefault();
      handleSave(entry);
    }
  }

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
            editing?.id === entry.id &&
            entry.status !== "sending" &&
            (!editing.sawEditingStatus || entry.status === "editing");
          const attachmentCount = countQueuedPromptAttachments(entry);
          const canEdit = entry.status === "waiting" || entry.status === "failed";
          const canSteer = entry.status === "waiting" && entry.priority !== "steer";
          const isSending = entry.status === "sending";
          const editedPatch = isEditing
            ? buildUpdatedQueuedPrompt(entry, editing.text, supportsImage)
            : null;

          if (isEditing) {
            return (
              <li
                key={entry.id}
                className="flex flex-col gap-2 bg-background/70 px-3 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusBadge entry={entry} isEditing />
                    {attachmentCount > 0 && (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 text-muted-foreground"
                        title={t("coding.queue.keepAttachmentsTitle", { count: attachmentCount })}
                      >
                        <Paperclip aria-hidden="true" className="size-3" />
                        {t("coding.queue.withAttachments", { count: attachmentCount })}
                      </span>
                    )}
                  </div>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {t("coding.queue.editHint")}
                  </span>
                </div>
                <Textarea
                  ref={textareaRef}
                  aria-label={t("coding.queue.editAria")}
                  rows={2}
                  value={editing.text}
                  onChange={(event) =>
                    setEditing((current) =>
                      current && current.id === entry.id
                        ? { ...current, text: event.target.value }
                        : current,
                    )
                  }
                  onKeyDown={(event) => handleEditKeyDown(event, entry)}
                  placeholder={
                    attachmentCount > 0
                      ? t("coding.queue.editPlaceholderAttachments")
                      : t("coding.queue.editPlaceholder")
                  }
                  className="min-h-14 max-h-36 bg-background text-sm leading-relaxed"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => cancelLocalEdit(entry.id)}
                  >
                    {t("common.cancel")}
                  </Button>
                  {entry.priority !== "steer" && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={!editedPatch}
                      onClick={() => handleSaveAndSteer(entry)}
                    >
                      <CornerDownLeft aria-hidden="true" />
                      {t("coding.queue.saveAndSteer")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    disabled={!editedPatch}
                    onClick={() => handleSave(entry)}
                  >
                    {t("common.save")}
                  </Button>
                </div>
              </li>
            );
          }

          return (
            <li
              key={entry.id}
              className="flex min-w-0 items-center gap-2 px-3 py-1.5 text-xs transition-colors hover:bg-accent/35"
            >
              <StatusBadge entry={entry} isEditing={false} />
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
                    onClick={() => beginEdit(entry)}
                  >
                    <Pencil aria-hidden="true" />
                    {t("coding.queue.edit")}
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={t("coding.queue.cancelQueue")}
                  title={t("coding.queue.cancelQueue")}
                  disabled={isSending}
                  onClick={() => handleRemove(entry.id)}
                >
                  <X aria-hidden="true" />
                  {t("common.cancel")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
