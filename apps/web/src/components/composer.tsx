import { ArrowUp, CornerDownLeft, Square } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { useFileDrop } from "../lib/coding/use-file-drop.ts";
import { isImeKey, shouldSendOnEnter } from "../lib/preferences.ts";
import { InputGroup, InputGroupButton, InputGroupTextarea } from "./ui/input-group.tsx";

export interface ComposerProps {
  value: string;
  onChange: (value: string, selectionStart?: number | null) => void;
  onCursorChange?: (selectionStart: number | null) => void;
  onSend: () => void;
  onAlternateSend?: () => void;
  onStop: () => void;
  /** agent 正在回复：主按钮变成停止。 */
  generating: boolean;
  allowSteer?: boolean;
  sendPending?: boolean;
  /** 没连上、版本太老时整个禁用。 */
  disabled?: boolean;
  placeholder?: string;
  variant?: "default" | "coding";
  leadingAction?: ReactNode;
  trailingAction?: (focusInput: () => void) => ReactNode;
  hasAttachments?: boolean;
  attachments?: ReactNode;
  renderSendAction?: (canSend: boolean) => ReactNode;
  /** 先给外面处理按键（比如 / 命令面板接管方向键和 Enter）。返回 true 表示已处理，输入框不再发送。 */
  onKeyDownBefore?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** 这个值一变，就把光标放进输入框；传了 cursorOffset 就放到指定位置，否则移到最后。 */
  focusKey?: number;
  cursorOffset?: number;
  /** 本机文件拖入后交给附件流程，不改变草稿，也不发送。 */
  onFilesDrop?: (files: File[]) => void;
}

/**
 * 对话输入框，胶囊形。Enter 发送，Shift+Enter 换行。
 * 输入法处理按键时，跳过命令菜单和发送快捷键。
 */
export function Composer({
  value,
  onChange,
  onCursorChange,
  onSend,
  onAlternateSend,
  onStop,
  generating,
  allowSteer = false,
  sendPending = false,
  disabled = false,
  placeholder = "发消息",
  variant = "default",
  leadingAction,
  trailingAction,
  hasAttachments = false,
  attachments,
  renderSendAction,
  onKeyDownBefore,
  focusKey,
  cursorOffset,
  onFilesDrop,
}: ComposerProps) {
  const coding = variant === "coding";
  const ref = useRef<HTMLTextAreaElement>(null);
  const cursorOffsetRef = useRef(cursorOffset);
  cursorOffsetRef.current = cursorOffset;
  const { draggingFiles, dropHandlers } = useFileDrop(
    onFilesDrop
      ? (files) => {
          onFilesDrop(files);
          ref.current?.focus();
        }
      : undefined,
    !disabled && !sendPending,
  );
  useEffect(() => {
    if (!focusKey) return;
    const input = ref.current;
    if (!input) return;
    input.focus();
    const pos =
      cursorOffsetRef.current !== undefined
        ? Math.max(0, Math.min(cursorOffsetRef.current, input.value.length))
        : input.value.length;
    input.setSelectionRange(pos, pos);
  }, [focusKey]);
  const hasContent = Boolean(value.trim()) || hasAttachments;
  const canSend = hasContent && !disabled && !sendPending && (!generating || allowSteer);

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

  return (
    <InputGroup
      aria-label="消息输入"
      data-dragging-files={draggingFiles || undefined}
      {...dropHandlers}
      className={`relative h-auto flex-col items-stretch gap-2 border border-border bg-muted py-1.5 pr-1.5 data-[dragging-files=true]:ring-2 data-[dragging-files=true]:ring-ring ${
        coding
          ? "rounded-xl! pl-1.5 has-[[data-slot=input-group-control]:focus-visible]:border-border has-[[data-slot=input-group-control]:focus-visible]:ring-0"
          : "rounded-2xl! pl-5"
      } ${disabled ? "opacity-50" : ""}`}
    >
      {draggingFiles && (
        <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[inherit] bg-background/95 text-sm text-foreground">
          松开以添加图片、文件或文件夹
        </span>
      )}
      {attachments && <div className="w-full px-2 pt-1.5">{attachments}</div>}
      <div className="flex w-full min-w-0 items-end gap-2">
        {leadingAction}
        <InputGroupTextarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-label="消息"
          onChange={(e) => onChange(e.target.value, e.target.selectionStart)}
          onSelect={(e) => onCursorChange?.(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          className={`field-sizing-content max-h-48 flex-1 resize-none bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed ${coding ? "min-h-8 px-0 py-1.5 leading-5" : "min-h-9 py-1.5"}`}
        />
        {generating && (
          <InputGroupButton
            variant={coding ? "ghost" : "default"}
            aria-label="停止"
            title="停止"
            onClick={onStop}
            disabled={disabled}
            size="icon-sm"
            className={coding ? undefined : "rounded-full"}
            type="button"
          >
            <Square
              size={20}
              className={coding ? "size-3" : undefined}
              aria-hidden="true"
              fill="currentColor"
            />
          </InputGroupButton>
        )}
        {(!generating || allowSteer) &&
          (!coding || hasContent) &&
          (renderSendAction ? (
            renderSendAction(canSend)
          ) : (
            <InputGroupButton
              variant={coding ? "ghost" : "default"}
              aria-label={generating ? "插话" : "发送"}
              title={generating ? "插话" : "发送"}
              onClick={() => {
                onSend();
                ref.current?.focus();
              }}
              disabled={!canSend}
              size="icon-sm"
              className="rounded-full"
              type="button"
            >
              {coding ? (
                <CornerDownLeft aria-hidden="true" />
              ) : (
                <ArrowUp size={20} aria-hidden="true" />
              )}
            </InputGroupButton>
          ))}
        {trailingAction?.(() => ref.current?.focus())}
      </div>
    </InputGroup>
  );
}
