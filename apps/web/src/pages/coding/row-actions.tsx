import { Ellipsis, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { cn } from "../../lib/utils.ts";

/** 左栏一行的一个操作。同一份列表既用在「…」菜单，也用在右键菜单，两边永远一致。 */
export type RowAction = {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  destructive?: boolean;
  /** 在这一项上面画一条分隔线。 */
  separatorBefore?: boolean;
};

/** 右键这一行时弹出同样的操作。children 必须是能接 ref 的单个元素。 */
export function RowContextMenu({
  actions,
  disabled = false,
  children,
}: {
  actions: RowAction[];
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={disabled || !actions.length}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-max min-w-44 whitespace-nowrap">
        {actions.map(
          ({ key, label, icon: Icon, onSelect, disabled, destructive, separatorBefore }) => (
            <RowItem key={key} separator={separatorBefore} kind="context">
              <ContextMenuItem
                variant={destructive ? "destructive" : "default"}
                disabled={disabled}
                onSelect={onSelect}
              >
                {Icon && <Icon />} {label}
              </ContextMenuItem>
            </RowItem>
          ),
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** 行尾悬停时出现的「…」按钮。 */
export function RowMenuButton({
  actions,
  label,
  disabled = false,
  className,
}: {
  actions: RowAction[];
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn("hover:bg-foreground/20! aria-expanded:bg-foreground/20!", className)}
          aria-label={label}
          title="更多"
          disabled={disabled || !actions.length}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-max min-w-44 whitespace-nowrap">
        {actions.map(
          ({ key, label, icon: Icon, onSelect, disabled, destructive, separatorBefore }) => (
            <RowItem key={key} separator={separatorBefore} kind="dropdown">
              <DropdownMenuItem
                variant={destructive ? "destructive" : "default"}
                disabled={disabled}
                onSelect={onSelect}
              >
                {Icon && <Icon />} {label}
              </DropdownMenuItem>
            </RowItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RowItem({
  separator,
  kind,
  children,
}: {
  separator?: boolean;
  kind: "context" | "dropdown";
  children: ReactNode;
}) {
  if (!separator) return children;
  return (
    <>
      {kind === "context" ? <ContextMenuSeparator /> : <DropdownMenuSeparator />}
      {children}
    </>
  );
}
