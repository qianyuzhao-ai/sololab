import { ArrowUp, Square } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";
import { shouldSendOnEnter, usePreferences } from "../lib/preferences.ts";
import { InputGroup, InputGroupButton, InputGroupTextarea } from "./ui/input-group.tsx";

export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  /** agent 正在回复：主按钮变成停止。 */
  generating: boolean;
  allowSteer?: boolean;
  sendPending?: boolean;
  /** 没连上、版本太老时整个禁用。 */
  disabled?: boolean;
  placeholder?: string;
}

/**
 * 对话输入框，胶囊形。Enter 发送，Shift+Enter 换行。
 * 中文输入法选字时按的 Enter 不算发送（isComposing），不然拼音会被直接发出去。
 */
export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  generating,
  allowSteer = false,
  sendPending = false,
  disabled = false,
  placeholder = "发消息",
}: ComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { sendMode } = usePreferences();
  const canSend =
    value.trim().length > 0 && !disabled && !sendPending && (!generating || allowSteer);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!shouldSendOnEnter(sendMode, { ...e, isComposing: e.nativeEvent.isComposing })) return;
    e.preventDefault();
    if (canSend) onSend();
  }

  return (
    <InputGroup
      aria-label="消息输入"
      className={`h-auto items-end gap-2 rounded-bubble! border border-border bg-muted py-1.5 pr-1.5 pl-5 ${
        disabled ? "opacity-50" : ""
      }`}
    >
      <InputGroupTextarea
        ref={ref}
        rows={1}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-label="消息"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        className="field-sizing-content max-h-48 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-base text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
      />
      {generating && (
        <InputGroupButton
          variant="default"
          aria-label="停止"
          title="停止"
          onClick={onStop}
          disabled={disabled}
          size="icon-sm"
          className="rounded-full"
          type="button"
        >
          <Square size={20} aria-hidden="true" fill="currentColor" />
        </InputGroupButton>
      )}
      {(!generating || allowSteer) && (
        <InputGroupButton
          variant="default"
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
          <ArrowUp size={20} aria-hidden="true" />
        </InputGroupButton>
      )}
    </InputGroup>
  );
}
