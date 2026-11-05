import { useEffect, useRef, useState } from "react";
import { normalizeCode, OTP_LENGTH } from "../lib/login-flow.ts";

export type CodeInputState = "default" | "error" | "expired";

export interface CodeInputProps {
  value: string;
  onChange: (value: string) => void;
  /** 输满 6 位时调用，用来自动提交。 */
  onComplete?: (value: string) => void;
  state?: CodeInputState;
  disabled?: boolean;
  /** 正在提交：不能改，但保持焦点。用 disabled 的话焦点会丢，出错后还得再点一下才能输。 */
  busy?: boolean;
  autoFocus?: boolean;
  /** 读屏软件念的名字。 */
  label?: string;
}

/**
 * 6 位验证码输入。
 *
 * 看起来是 6 个格子，其实只有一个透明的输入框盖在上面：
 * 粘贴整串、iOS 自动填充短信 / 邮件验证码、删除键，都跟普通输入框一样好用。
 */
export function CodeInput({
  value,
  onChange,
  onComplete,
  state = "default",
  disabled = false,
  busy = false,
  autoFocus = false,
  label = "验证码",
}: CodeInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  // 只在第一次出现时抢一次焦点。验证码页就这一件事，打开就能直接输。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 故意只在挂载时执行
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, []);
  // 出错时把整串选中：直接输新的就会替换掉，不用先一个个删。
  useEffect(() => {
    if (state === "error") inputRef.current?.select();
  }, [state]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, i) => value[i] ?? "");
  const activeIndex = Math.min(value.length, OTP_LENGTH - 1);

  return (
    <div
      data-state={state}
      className={`relative inline-flex gap-2.5 ${state === "expired" ? "opacity-45" : ""}`}
    >
      {digits.map((digit, i) => {
        const active = focused && state === "default" && i === activeIndex;
        return (
          <span
            // 位置固定的 6 个格子，用下标当 key 没问题
            // biome-ignore lint/suspicious/noArrayIndexKey: 格子数量和顺序永远不变
            key={i}
            aria-hidden="true"
            className={`flex h-15 w-13 items-center justify-center rounded-md border bg-muted text-2xl text-foreground ${
              state === "error"
                ? "border-status-failed ring-1 ring-status-failed"
                : active
                  ? "border-primary ring-1 ring-primary"
                  : "border-border"
            }`}
          >
            {digit || (active && <span className="h-6 w-0.5 animate-pulse bg-primary" />)}
          </span>
        );
      })}
      <input
        ref={inputRef}
        aria-label={label}
        aria-invalid={state === "error" ? true : undefined}
        value={value}
        disabled={disabled || state === "expired"}
        readOnly={busy}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={OTP_LENGTH}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const next = normalizeCode(e.target.value);
          onChange(next);
          if (next.length === OTP_LENGTH && next !== value) onComplete?.(next);
        }}
        className="absolute inset-0 cursor-text bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent disabled:cursor-not-allowed"
      />
    </div>
  );
}
