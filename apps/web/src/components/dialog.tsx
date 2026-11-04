import * as RadixDialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { IconButton } from "./icon-button.tsx";
import { CloseIcon } from "./icons.tsx";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** 标题下面的一句说明，读屏软件也会念。 */
  description?: string;
  /** 宽度：m = 520（表单），s = 420（确认对话框）。 */
  size?: "m" | "s";
  children: ReactNode;
  /** 底部按钮区。 */
  footer?: ReactNode;
}

/**
 * 对话框：编辑表单、删除确认这些。交互（焦点锁定、Esc 关闭、读屏）交给 Radix，样式按设计稿。
 * 遮罩用侧栏底色加模糊：深色模式下变暗，浅色模式下是磨砂白，只用现有 token。
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  size = "m",
  children,
  footer,
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-bg-sidebar/70 backdrop-blur-sm" />
        <RadixDialog.Content
          className={`fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-surface px-6 py-5 shadow-2xl outline-none ${
            size === "m" ? "max-w-[520px]" : "max-w-[420px]"
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="flex flex-1 flex-col gap-1">
              <RadixDialog.Title className="m-0 text-title font-semibold">
                {title}
              </RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="m-0 text-fg-muted">
                  {description}
                </RadixDialog.Description>
              ) : (
                <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close asChild>
              <IconButton label="关闭" className="-mt-1 -mr-2">
                <CloseIcon />
              </IconButton>
            </RadixDialog.Close>
          </div>
          {children}
          {footer && <div className="flex items-center gap-3 pt-2">{footer}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
