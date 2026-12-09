"use client";

import { cn } from "cn";
import * as ResizablePrimitive from "react-resizable-panels";

function ResizablePanelGroup({ className, ...props }: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn("flex h-full w-full aria-[orientation=vertical]:flex-col", className)}
      {...props}
    />
  );
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

/**
 * 面板拖拽分隔条：
 * - `default`：1px 细线，用于单张卡片内部再分栏（如 Git 面板内部）；
 * - `gap`：8px 透明缝隙 + 居中圆角胶囊触控条，用于多张独立圆角卡片之间（侧栏、分屏、右侧工具栏）。
 */
function ResizableHandle({
  withHandle,
  variant = "default",
  className,
  ...props
}: ResizablePrimitive.SeparatorProps & {
  withHandle?: boolean;
  variant?: "default" | "gap";
}) {
  if (variant === "gap") {
    return (
      <ResizablePrimitive.Separator
        data-slot="resizable-handle"
        data-variant="gap"
        className={cn(
          "group/handle relative flex w-2 shrink-0 cursor-col-resize items-center justify-center bg-transparent outline-none select-none aria-[orientation=horizontal]:h-2 aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:cursor-row-resize [&>span]:h-9 [&>span]:w-1 hover:[&>span]:h-12 focus-visible:[&>span]:h-12 data-[separator=active]:[&>span]:h-14 aria-[orientation=horizontal]:[&>span]:h-1 aria-[orientation=horizontal]:[&>span]:w-9 aria-[orientation=horizontal]:hover:[&>span]:h-1 aria-[orientation=horizontal]:hover:[&>span]:w-12 aria-[orientation=horizontal]:focus-visible:[&>span]:h-1 aria-[orientation=horizontal]:focus-visible:[&>span]:w-12 aria-[orientation=horizontal]:data-[separator=active]:[&>span]:h-1 aria-[orientation=horizontal]:data-[separator=active]:[&>span]:w-14",
          className,
        )}
        {...props}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none shrink-0 rounded-full bg-foreground/20 ring-1 ring-background/40 transition-[width,height,background-color] duration-150 ease-out group-hover/handle:bg-foreground/45 group-focus-visible/handle:bg-ring group-data-[separator=active]/handle:bg-foreground/70 dark:bg-white/25 dark:ring-black/30 dark:group-hover/handle:bg-white/55 dark:group-data-[separator=active]/handle:bg-white/80"
        />
      </ResizablePrimitive.Separator>
    );
  }

  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      data-variant="default"
      className={cn(
        "relative flex w-px items-center justify-center bg-border ring-offset-background after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 [&[aria-orientation=horizontal]>div]:rotate-90",
        className,
      )}
      {...props}
    >
      {withHandle && <div className="z-10 flex h-6 w-1 shrink-0 rounded-lg bg-border" />}
    </ResizablePrimitive.Separator>
  );
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
