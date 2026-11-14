import { ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/utils.ts";
import { PageIcon } from "./page-icon.tsx";

/**
 * 页面树的一行。样子跟文件树的行（FileTreeRow）一致，多了两样文件树没有的：
 * 展开箭头和点这一行是分开的（点箭头展开，点标题打开这一页）；右边能放悬停才出现的操作。
 * 只管长什么样，展开、打开、拖动由外面处理。
 */
export function PageTreeRow({
  title,
  icon,
  depth,
  hasChildren,
  expanded = false,
  selected = false,
  disabled = false,
  onToggle,
  onOpen,
  action,
  className,
  ...props
}: {
  title: string;
  icon?: string | null;
  depth: number;
  hasChildren: boolean;
  expanded?: boolean;
  selected?: boolean;
  disabled?: boolean;
  onToggle?: () => void;
  onOpen: () => void;
  /** 放在最右边，鼠标移上来或者键盘焦点在里面时才显示。 */
  action?: ReactNode;
} & Omit<ComponentProps<"div">, "children" | "title">) {
  return (
    <div
      className={cn(
        "group/page relative flex h-7 w-full min-w-0 items-center rounded-sm text-sm hover:bg-accent has-[:focus-visible]:bg-accent",
        selected && "bg-accent",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
      {...props}
      style={{ ...props.style, paddingLeft: `calc(var(--spacing) * ${depth * 3 + 1})` }}
    >
      {hasChildren && onToggle ? (
        <button
          type="button"
          aria-label={expanded ? "收起子页面" : "展开子页面"}
          aria-expanded={expanded}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10"
          onClick={onToggle}
        >
          <ChevronRight
            aria-hidden="true"
            className={cn("size-3.5 transition-transform", expanded && "rotate-90")}
          />
        </button>
      ) : (
        <span aria-hidden="true" className="size-5 shrink-0" />
      )}
      <button
        type="button"
        title={title}
        disabled={disabled}
        aria-current={selected || undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-2 pl-0.5 text-left outline-none"
        onClick={onOpen}
      >
        <PageIcon icon={icon} className="size-3.5 text-sm" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
      </button>
      {action && (
        <div className="flex shrink-0 items-center pr-1 opacity-0 group-hover/page:opacity-100 has-[:focus-visible]:opacity-100">
          {action}
        </div>
      )}
    </div>
  );
}
