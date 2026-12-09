import { ArrowUp, CornerDownLeft, Square } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { extractPastedImageFiles, isClipboardDataEmpty } from "../lib/coding/clipboard-images.ts";
import type { ComposerInlineToken } from "../lib/coding/composer-tokens.ts";
import { useFileDrop } from "../lib/coding/use-file-drop.ts";
import { useT } from "../lib/i18n/index.ts";
import { isImeKey, shouldSendOnEnter } from "../lib/preferences.ts";
import {
  type ComposerKeyEvent,
  ComposerTokenInput,
  type ComposerTokenInputHandle,
} from "./composer-token-input.tsx";
import { InputGroup, InputGroupButton, InputGroupTextarea } from "./ui/input-group.tsx";

export interface ComposerProps {
  value: string;
  onChange: (value: string, selectionStart?: number | null) => void;
  /** 传入内联标签后，输入区升级为支持 `@` / `/` 原子标签的编辑器。 */
  tokens?: readonly ComposerInlineToken[];
  onTokensChange?: (value: string, tokens: ComposerInlineToken[], selectionStart: number) => void;
  onCursorChange?: (selectionStart: number | null) => void;
  onSend: () => void;
  onAlternateSend?: () => void;
  onStop: () => void;
  /** agent 正在回复：主按钮变成停止。 */
  generating: boolean;
  allowSteer?: boolean;
  sendLabel?: string;
  sendPending?: boolean;
  /** 没连上、版本太老时整个禁用。 */
  disabled?: boolean;
  placeholder?: string;
  variant?: "default" | "coding";
  leadingAction?: ReactNode;
  trailingAction?: (focusInput: () => void) => ReactNode;
  /** 在 trailingAction 与右侧主操作（停止/发送）之间显示 1px 竖线分隔，避免语音输入与停止 Agent 同时出现时挤在一起。 */
  trailingDivider?: boolean;
  hasAttachments?: boolean;
  attachments?: ReactNode;
  renderSendAction?: (canSend: boolean) => ReactNode;
  /** 先给外面处理按键（比如 / 命令面板接管方向键和 Enter）。返回 true 表示已处理，输入框不再发送。 */
  onKeyDownBefore?: (event: ComposerKeyEvent) => boolean;
  /** 这个值一变，就把光标放进输入框；传了 cursorOffset 就放到指定位置，否则移到最后。 */
  focusKey?: number;
  cursorOffset?: number;
  /** 本机文件拖入后交给附件流程，不改变草稿，也不发送。 */
  onFilesDrop?: (files: File[]) => void;
  /** 剪贴板粘贴图片后交给附件流程，不改变草稿，也不发送。 */
  onImagesPaste?: (files: File[]) => void;
  /** 粘贴事件的 clipboardData 为空时的兜底回调（桌面端尝试读取系统剪贴板图片）。 */
  onEmptyPaste?: () => void;
  /** 语音未处理完的文字区间：该区间以灰色显示，处理完成后清除即恢复正常颜色。 */
  pendingRange?: { start: number; end: number } | null;
}

/**
 * 对话输入框，胶囊形。Enter 发送，Shift+Enter 换行。
 * 输入法处理按键时，跳过命令菜单和发送快捷键。
 */
export function Composer({
  value,
  onChange,
  tokens,
  onTokensChange,
  onCursorChange,
  onSend,
  onAlternateSend,
  onStop,
  generating,
  allowSteer = false,
  sendLabel,
  sendPending = false,
  disabled = false,
  placeholder,
  variant = "default",
  leadingAction,
  trailingAction,
  trailingDivider = false,
  hasAttachments = false,
  attachments,
  renderSendAction,
  onKeyDownBefore,
  focusKey,
  cursorOffset,
  onFilesDrop,
  onImagesPaste,
  onEmptyPaste,
  pendingRange,
}: ComposerProps) {
  const { t } = useT();
  const effectivePlaceholder = placeholder ?? t("composer.placeholder");
  const coding = variant === "coding";
  const usingTokenInput = tokens !== undefined;
  const ref = useRef<HTMLTextAreaElement>(null);
  const tokenInputRef = useRef<ComposerTokenInputHandle>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const cursorOffsetRef = useRef(cursorOffset);
  cursorOffsetRef.current = cursorOffset;

  function focusInput() {
    if (usingTokenInput) {
      tokenInputRef.current?.focus();
      return;
    }
    ref.current?.focus();
  }

  const canPasteImages = !disabled && !sendPending;
  const { draggingFiles, dropHandlers } = useFileDrop(
    onFilesDrop
      ? (files) => {
          onFilesDrop(files);
          focusInput();
        }
      : undefined,
    !disabled && !sendPending,
  );
  useEffect(() => {
    if (!focusKey || usingTokenInput) return;
    const input = ref.current;
    if (!input) return;
    input.focus();
    const pos =
      cursorOffsetRef.current !== undefined
        ? Math.max(0, Math.min(cursorOffsetRef.current, input.value.length))
        : input.value.length;
    input.setSelectionRange(pos, pos);
  }, [focusKey, usingTokenInput]);
  const hasContent = Boolean(value.trim()) || hasAttachments;
  const canSend = hasContent && !disabled && !sendPending && (!generating || allowSteer);
  const activePending =
    !usingTokenInput &&
    pendingRange &&
    pendingRange.start >= 0 &&
    pendingRange.end > pendingRange.start &&
    pendingRange.start < value.length
      ? {
          start: pendingRange.start,
          end: Math.min(pendingRange.end, value.length),
        }
      : null;
  const textLayoutClass = coding
    ? "min-h-8 px-0 py-1.5 text-base leading-5 md:text-sm"
    : "min-h-9 px-2.5 py-1.5 text-base md:text-sm";

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (isImeKey(e.nativeEvent)) return;
    if (onKeyDownBefore?.(e)) {
      e.preventDefault();
      return;
    }
    if (!shouldSendOnEnter(e.nativeEvent)) return;
    e.preventDefault();
    if (canSend) {
      if (e.metaKey && onAlternateSend) onAlternateSend();
      else onSend();
    }
  }

  function handleTextareaPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (!canPasteImages) return;
    const images = extractPastedImageFiles(e.clipboardData);
    if (images.length > 0 && onImagesPaste) {
      e.preventDefault();
      onImagesPaste(images);
      return;
    }
    if (onEmptyPaste && isClipboardDataEmpty(e.clipboardData)) {
      onEmptyPaste();
    }
  }

  return (
    <InputGroup
      aria-label={t("composer.inputAria")}
      data-dragging-files={draggingFiles || undefined}
      {...dropHandlers}
      className={`relative h-auto flex-col items-stretch gap-2 border border-border py-1.5 pr-1.5 data-[dragging-files=true]:ring-2 data-[dragging-files=true]:ring-ring ${
        coding
          ? "rounded-[24px]! bg-surface-elevated pl-1.5 shadow-elevation-default dark:bg-surface-elevated has-[[data-slot=input-group-control]:focus-visible]:border-border has-[[data-slot=input-group-control]:focus-visible]:ring-0"
          : "rounded-2xl! bg-muted pl-5"
      } ${disabled ? "opacity-50" : ""}`}
    >
      {draggingFiles && (
        <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[inherit] bg-background/95 text-sm text-foreground">
          {t("composer.dropHint")}
        </span>
      )}
      {attachments && <div className="w-full px-2 pt-1.5">{attachments}</div>}
      <div className="flex w-full min-w-0 items-end gap-2">
        {leadingAction}
        <div className="relative min-w-0 flex-1">
          {usingTokenInput ? (
            <ComposerTokenInput
              ref={tokenInputRef}
              value={value}
              tokens={tokens}
              onChange={(nextValue, nextTokens, selectionStart) => {
                if (onTokensChange) {
                  onTokensChange(nextValue, nextTokens, selectionStart);
                } else {
                  onChange(nextValue, selectionStart);
                }
              }}
              onCursorChange={(selectionStart) => onCursorChange?.(selectionStart)}
              onKeyDownBefore={onKeyDownBefore}
              onImagesPaste={canPasteImages ? onImagesPaste : undefined}
              onEmptyPaste={canPasteImages ? onEmptyPaste : undefined}
              onSend={onSend}
              onAlternateSend={onAlternateSend}
              canSend={canSend}
              disabled={disabled}
              placeholder={effectivePlaceholder}
              variant={variant}
              focusKey={focusKey}
              cursorOffset={cursorOffset}
              pendingRange={pendingRange}
            />
          ) : (
            <>
              {activePending && (
                <div
                  ref={mirrorRef}
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words ${textLayoutClass}`}
                >
                  <span className="text-foreground">{value.slice(0, activePending.start)}</span>
                  <span className="text-muted-foreground">
                    {value.slice(activePending.start, activePending.end)}
                  </span>
                  <span className="text-foreground">{value.slice(activePending.end)}</span>
                  {value.endsWith("\n") ? "\n" : null}
                </div>
              )}
              <InputGroupTextarea
                ref={ref}
                rows={1}
                value={value}
                disabled={disabled}
                placeholder={effectivePlaceholder}
                aria-label={t("composer.messageAria")}
                onChange={(e) => onChange(e.target.value, e.target.selectionStart)}
                onSelect={(e) => onCursorChange?.(e.currentTarget.selectionStart)}
                onScroll={(e) => {
                  if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
                }}
                onKeyDown={onKeyDown}
                onPaste={handleTextareaPaste}
                className={`field-sizing-content max-h-48 w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed ${textLayoutClass} ${
                  activePending
                    ? "text-transparent caret-foreground selection:bg-primary/20"
                    : "text-foreground"
                }`}
              />
            </>
          )}
        </div>
        {coding && trailingAction?.(focusInput)}
        {coding && trailingDivider && (
          <span aria-hidden="true" className="mx-0.5 mb-1.5 h-4.5 w-px shrink-0 bg-border" />
        )}
        {(!generating || allowSteer) &&
          (!coding || hasContent) &&
          (renderSendAction ? (
            renderSendAction(canSend)
          ) : (
            <InputGroupButton
              variant={coding && generating ? "ghost" : "default"}
              aria-label={sendLabel ?? (generating ? t("composer.steer") : t("composer.send"))}
              title={sendLabel ?? (generating ? t("composer.steer") : t("composer.send"))}
              onClick={() => {
                onSend();
                focusInput();
              }}
              disabled={!canSend}
              size="icon-sm"
              className="rounded-full"
              type="button"
            >
              {coding && generating ? (
                <CornerDownLeft className="size-3.5" aria-hidden="true" />
              ) : (
                <ArrowUp size={20} className={coding ? "size-4" : undefined} aria-hidden="true" />
              )}
            </InputGroupButton>
          ))}
        {generating && (
          <InputGroupButton
            variant={coding ? "default" : "destructive"}
            aria-label={t("composer.stop")}
            title={t("composer.stop")}
            onClick={onStop}
            disabled={disabled}
            size="icon-sm"
            className="rounded-full"
            type="button"
          >
            <Square
              size={20}
              className={coding ? "size-2.5" : undefined}
              aria-hidden="true"
              fill="currentColor"
            />
          </InputGroupButton>
        )}
        {!coding && trailingAction?.(focusInput)}
      </div>
    </InputGroup>
  );
}
