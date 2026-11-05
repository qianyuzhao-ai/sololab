import type { ButtonHTMLAttributes, ReactNode } from "react";

export type IconButtonVariant = "ghost" | "filled" | "accent";

const variantClass: Record<IconButtonVariant, string> = {
  ghost: "text-muted-foreground hover:bg-accent hover:text-foreground",
  filled: "bg-accent text-foreground hover:bg-border",
  accent: "bg-primary text-primary-foreground hover:opacity-90",
};

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 读屏软件念的文字，也是鼠标悬停时的提示。图标按钮必须有。 */
  label: string;
  variant?: IconButtonVariant;
  /** m = 36px（默认），s = 28px（消息悬停操作这种密的地方）。 */
  size?: "m" | "s";
  children: ReactNode;
}

/** 圆形图标按钮。界面里的操作默认都用它。 */
export function IconButton({
  label,
  variant = "ghost",
  size = "m",
  className = "",
  type = "button",
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-35 ${
        size === "m" ? "size-9" : "size-7"
      } ${variantClass[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
