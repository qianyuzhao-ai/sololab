import type { ButtonHTMLAttributes } from "react";

/**
 * 按钮的样式。
 * - primary：每屏最主要的一个操作（发送验证码、下一步）
 * - secondary：次要操作（测试连接、取消）
 * - ghost：工具栏、列表行里的轻操作（跳过、退出）
 * - danger：删除、解绑这类不能撤销的，只放在确认对话框里
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const variantClass: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-foreground hover:opacity-90",
  secondary: "border border-border bg-muted text-foreground hover:bg-accent",
  ghost: "text-foreground hover:bg-accent",
  danger: "bg-destructive text-primary-foreground hover:opacity-90",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** 撑满父容器宽度，高一点。表单底部的主按钮用。 */
  block?: boolean;
  /** 正在提交：禁用按钮，文字后面跟省略号。 */
  loading?: boolean;
}

/** 带文字的胶囊按钮。只用在必须写清楚动作的地方，其他操作用 IconButton。 */
export function Button({
  variant = "primary",
  block = false,
  loading = false,
  disabled,
  className = "",
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-4 text-base transition-opacity duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
        block ? "w-full py-3" : "py-2"
      } ${variantClass[variant]} ${className}`}
      {...rest}
    >
      {children}
      {loading && <span aria-hidden="true">…</span>}
    </button>
  );
}
