import { useEffect, useRef } from "react";
import { normalizeCode, OTP_LENGTH } from "../lib/login-flow.ts";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "./ui/input-otp.tsx";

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
 * 6 位验证码输入。在 shadcn 的 InputOTP（底层 input-otp）上搭：
 * 看起来是 6 个格子，其实是一个输入框，粘贴整串、系统自动填充短信 / 邮件验证码、删除键都跟普通输入框一样。
 *
 * 我们自己加的：全角数字这类先用 normalizeCode 转成半角；出错时把整串选中，直接输新的就替换掉；
 * 过期时变灰不能输；提交中只读但不丢焦点。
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
  // 出错时把整串选中：直接输新的就会替换掉，不用先一个个删。
  useEffect(() => {
    if (state === "error") inputRef.current?.select();
  }, [state]);
  const invalid = state === "error" ? true : undefined;

  return (
    <InputOTP
      ref={inputRef}
      aria-label={label}
      aria-invalid={invalid}
      maxLength={OTP_LENGTH}
      value={value}
      autoFocus={autoFocus}
      disabled={disabled || state === "expired"}
      readOnly={busy}
      data-state={state}
      onChange={(raw) => {
        const next = normalizeCode(raw);
        onChange(next);
        if (next.length === OTP_LENGTH && next !== value) onComplete?.(next);
      }}
      containerClassName={state === "expired" ? "opacity-45" : undefined}
    >
      <InputOTPGroup className="gap-2.5">
        {Array.from({ length: OTP_LENGTH }, (_, i) => (
          <InputOTPSlot
            // 位置固定的 6 个格子，用下标当 key 没问题
            // biome-ignore lint/suspicious/noArrayIndexKey: 格子数量和顺序永远不变
            key={i}
            index={i}
            aria-invalid={invalid}
            className="h-15 w-13 rounded-md border text-2xl first:rounded-md last:rounded-md"
          />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}
