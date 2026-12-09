import type { CSSProperties } from "react";
import { Toaster } from "sonner";
import { usePreferences } from "../lib/preferences.ts";

/**
 * 全局轻提示挂载点。
 *
 * 为什么单独包一层：
 * - 跟随应用的深浅色（`system` / `light` / `dark`）并绑定 shadcn 语义色；
 * - 即使在 Radix Dialog 打开、body 禁用指针事件时，也保持浮在弹窗上方且按钮（如「撤销」）可点。
 */
export function AppToaster() {
  const { theme } = usePreferences();

  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      closeButton={false}
      className="pointer-events-auto z-[100]"
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "pointer-events-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-elevation-floating",
          description: "text-muted-foreground",
          actionButton: "bg-primary text-primary-foreground",
          cancelButton: "bg-muted text-muted-foreground",
        },
      }}
    />
  );
}
