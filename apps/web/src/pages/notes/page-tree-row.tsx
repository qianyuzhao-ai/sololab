import { ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";
import { PageIcon } from "./page-icon.tsx";
import { splitHighlightParts } from "./page-tree.ts";

/** 把搜索/筛选命中的词标出来。terms 是用空格隔开的那几个词。 */
export function HighlightedText({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (!terms.length) return text;
  return splitHighlightParts(text, terms).map((part) =>
    part.matched ? (
      <mark key={part.key} className="rounded-xs bg-amber-200 text-foreground dark:bg-amber-500/40">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

/**
 * 页面树的一行。平时显示图标，有子页面时悬停或键盘聚焦才在原位换成展开箭头。
 * 点箭头展开，点标题打开这一页；右边能放悬停才出现的操作。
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
  const { t } = useT();
  const canToggle = hasChildren && Boolean(onToggle);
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
      {canToggle && (
        <button
          type="button"
          disabled={disabled}
          aria-label={expanded ? t("notes.tree.collapseSubpages") : t("notes.tree.expandSubpages")}
          aria-expanded={expanded}
          className="relative flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10"
          onClick={onToggle}
        >
          <PageIcon
            icon={icon}
            className="size-3.5 text-sm group-hover/page:opacity-0 group-has-[:focus-visible]/page:opacity-0"
          />
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "absolute size-3.5 opacity-0 group-hover/page:opacity-100 group-has-[:focus-visible]/page:opacity-100",
              expanded && "rotate-90",
            )}
          />
        </button>
      )}
      <button
        type="button"
        title={title}
        disabled={disabled}
        aria-current={selected || undefined}
        className={cn(
          "flex h-full min-w-0 flex-1 items-center gap-1.5 pr-2 text-left outline-none",
          canToggle && "pl-1.5",
        )}
        onClick={onOpen}
      >
        {!canToggle && (
          <span className="flex size-5 shrink-0 items-center justify-center">
            <PageIcon icon={icon} className="size-3.5 text-sm" />
          </span>
        )}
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
