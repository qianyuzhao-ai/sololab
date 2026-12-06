import { type ReactNode, useRef } from "react";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  Dialog as DialogRoot,
  DialogTitle,
} from "./ui/dialog.tsx";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** 标题下面的一句说明，读屏软件也会念。 */
  description?: string;
  /** 宽度：m = 520（表单），s = 420（确认），l = 1000（设置）。 */
  size?: "m" | "s" | "l";
  /** 带侧栏的大弹窗，正文自行管理滚动。 */
  sidebar?: ReactNode;
  closeControl?: ReactNode;
  children: ReactNode;
  /** 底部按钮区。 */
  footer?: ReactNode;
}

// 宽度用 4px 网格的倍数：s = 105 × 4 = 420，m = 130 × 4 = 520。
const WIDTH = { s: "sm:max-w-105", m: "sm:max-w-130", l: "" } as const;

function isToastEventTarget(target: EventTarget | null | undefined): boolean {
  return target instanceof Element && Boolean(target.closest("[data-sonner-toaster]"));
}

/**
 * 我们自己的弹窗：编辑表单、删除确认、偏好设置。在 shadcn 的 Dialog 上搭，统一了几件事：
 * 标题 + 说明 + 正文 + 底部按钮区的结构、三档宽度、带侧栏的大弹窗，
 * 关掉以后焦点回到打开它的那个元素（不一定是 DialogTrigger，所以自己记）。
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
  closeControl,
}: DialogProps) {
  const trigger = useRef<HTMLElement | null>(null);
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={!closeControl}
        onPointerDownOutside={(event) => {
          if (
            isToastEventTarget(event.target) ||
            isToastEventTarget(event.detail?.originalEvent?.target)
          ) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (
            isToastEventTarget(event.target) ||
            isToastEventTarget(event.detail?.originalEvent?.target)
          ) {
            event.preventDefault();
          }
        }}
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
        className={
          sidebar
            ? "flex h-175 flex-col max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[min(calc(var(--spacing)*250),calc(100%-2rem))]"
            : `max-h-[calc(100dvh-2rem)] overflow-y-auto ${WIDTH[size]}`
        }
      >
        {closeControl}
        <DialogHeader className={sidebar ? "sr-only" : "pr-8"}>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? undefined : "sr-only"}>
            {description ?? title}
          </DialogDescription>
        </DialogHeader>
        {sidebar ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col sm:flex-row">
            {sidebar}
            {children}
          </div>
        ) : (
          children
        )}
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </DialogRoot>
  );
}
