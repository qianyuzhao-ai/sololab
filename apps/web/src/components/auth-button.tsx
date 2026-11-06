import { MailIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AppleLogo, GoogleLogo } from "./brand-logos.tsx";

export type AuthProvider = "apple" | "google" | "email";

const labels: Record<AuthProvider, string> = {
  apple: "通过 Apple 继续",
  google: "通过 Google 继续",
  email: "用邮箱继续",
};

const logos: Record<AuthProvider, ReactNode> = {
  apple: <AppleLogo className="size-5" />,
  google: <GoogleLogo className="size-5" />,
  email: <MailIcon size={20} aria-hidden="true" />,
};

export interface AuthButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  provider: AuthProvider;
}

/**
 * 登录方式按钮，360×48 胶囊。
 * Apple 按官方规范用反色实心（深色模式白底黑字，浅色模式黑底白字），Google 和邮箱用描边。
 * 左边是官方标志：Apple 单色跟着文字颜色走，Google 用四色 G。
 */
export function AuthButton({
  provider,
  className = "",
  type = "button",
  ...rest
}: AuthButtonProps) {
  const apple = provider === "apple";
  return (
    <button
      type={type}
      className={`inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-full text-base transition-opacity duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
        apple
          ? "bg-foreground text-background hover:opacity-90"
          : "border border-border bg-muted text-foreground hover:bg-accent"
      } ${className}`}
      {...rest}
    >
      {logos[provider]}
      {labels[provider]}
    </button>
  );
}
