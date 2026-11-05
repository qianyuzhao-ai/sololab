import * as RadixDialog from "@radix-ui/react-dialog";
import { type ReactNode, useRef } from "react";
import { IconButton } from "./icon-button.tsx";
import { CloseIcon } from "./icons.tsx";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** 标题下面的一句说明，读屏软件也会念。 */
  description?: string;
  /** 宽度：m = 520（表单），s = 420（确认），l = 1120（设置）。 */
  size?: "m" | "s" | "l";
  /** 带侧栏的大弹窗，正文自行管理滚动。 */
  sidebar?: ReactNode;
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
  sidebar,
}: DialogProps) {
  const trigger = useRef<HTMLElement | null>(null);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-bg-sidebar/70 backdrop-blur-sm" />
        <RadixDialog.Content
          onOpenAutoFocus={() => {
            trigger.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            if (trigger.current?.isConnected) {
              event.preventDefault();
              trigger.current.focus();
            }
          }}
          className={`fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-var(--spacing)*8)] w-[calc(100vw-var(--spacing)*8)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border bg-surface shadow-2xl outline-none ${
            size === "l"
              ? "h-190 max-w-280 overflow-hidden"
              : `gap-4 overflow-y-auto px-6 py-5 ${size === "m" ? "max-w-[520px]" : "max-w-[420px]"}`
          }`}
        >
          <div className={sidebar ? "sr-only" : "flex items-start gap-3"}>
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
            {!sidebar && (
              <RadixDialog.Close asChild>
                <IconButton label="关闭" className="-mt-1 -mr-2">
                  <CloseIcon />
                </IconButton>
              </RadixDialog.Close>
            )}
          </div>
          {sidebar ? (
            <>
              <RadixDialog.Close asChild>
                <IconButton label="关闭偏好设置" className="absolute top-4 right-4 size-11">
                  <CloseIcon />
                </IconButton>
              </RadixDialog.Close>
              <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
                {sidebar}
                {children}
              </div>
            </>
          ) : (
            children
          )}
          {footer && <div className="flex items-center gap-3 pt-2">{footer}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
