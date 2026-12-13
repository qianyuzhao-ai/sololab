import { Check, Ellipsis, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";

/** 左栏一行的一个操作。同一份列表既用在「…」菜单，也用在右键菜单，两边永远一致。 */
export type RowAction = {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  /** 在这一项上面画一条分隔线。 */
  separatorBefore?: boolean;
  /** 可选勾选态（主要用于排序、分组等选项子菜单）。 */
  checked?: boolean;
  /** 可选右侧灰色快捷键提示文字（例如 R / P / A）。 */
  shortcut?: string;
  /** 可选二级子菜单（例如 Copy > / Fork > / Split >）。 */
  children?: RowAction[];
};

function renderContextAction(action: RowAction): ReactNode {
  const {
    key,
    label,
    icon: Icon,
    onSelect,
    disabled,
    destructive,
    separatorBefore,
    checked,
    shortcut,
    children,
  } = action;
  const content =
    children && children.length > 0 ? (
      <ContextMenuSub>
        <ContextMenuSubTrigger disabled={disabled}>
          {Icon && <Icon />} {label}
        </ContextMenuSubTrigger>
        <ContextMenuPortal>
          <ContextMenuSubContent
            data-menu-kind="row-action"
            sideOffset={4}
            alignOffset={-5}
            className="z-51 w-max min-w-44 whitespace-nowrap"
          >
            {children.map(renderContextAction)}
          </ContextMenuSubContent>
        </ContextMenuPortal>
      </ContextMenuSub>
    ) : (
      <ContextMenuItem
        variant={destructive ? "destructive" : "default"}
        disabled={disabled}
        onSelect={onSelect}
      >
        {Icon && <Icon />}
        <span className="flex-1">{label}</span>
        {shortcut && (
          <span className="ml-4 font-sans text-xs text-muted-foreground/80">{shortcut}</span>
        )}
        {checked && <Check className="ml-2 size-3.5" />}
      </ContextMenuItem>
    );

  return (
    <RowItem key={key} separator={separatorBefore} kind="context">
      {content}
    </RowItem>
  );
}

function renderDropdownAction(action: RowAction): ReactNode {
  const {
    key,
    label,
    icon: Icon,
    onSelect,
    disabled,
    destructive,
    separatorBefore,
    checked,
    shortcut,
    children,
  } = action;
  const content =
    children && children.length > 0 ? (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger disabled={disabled}>
          {Icon && <Icon />} {label}
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent
            data-menu-kind="row-action"
            sideOffset={4}
            alignOffset={-5}
            className="z-51 w-max min-w-44 whitespace-nowrap"
          >
            {children.map(renderDropdownAction)}
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
    ) : (
      <DropdownMenuItem
        variant={destructive ? "destructive" : "default"}
        disabled={disabled}
        onSelect={onSelect}
      >
        {Icon && <Icon />}
        <span className="flex-1">{label}</span>
        {shortcut && (
          <span className="ml-4 font-sans text-xs text-muted-foreground/80">{shortcut}</span>
        )}
        {checked && <Check className="ml-2 size-3.5" />}
      </DropdownMenuItem>
    );

  return (
    <RowItem key={key} separator={separatorBefore} kind="dropdown">
      {content}
    </RowItem>
  );
}

function keepInlineRenameFocus(event: Event) {
  if (
    document.activeElement instanceof HTMLElement &&
    document.activeElement.dataset.inlineRenameInput === "true"
  ) {
    event.preventDefault();
  }
}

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
      <ContextMenuContent
        data-menu-kind="row-action"
        onCloseAutoFocus={keepInlineRenameFocus}
        className="w-max min-w-44 whitespace-nowrap"
      >
        {actions.map(renderContextAction)}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** 行尾悬停时出现的「…」/「⋮」按钮。 */
export function RowMenuButton({
  actions,
  label,
  disabled = false,
  className,
  icon: TriggerIcon = Ellipsis,
}: {
  actions: RowAction[];
  label: string;
  disabled?: boolean;
  className?: string;
  icon?: LucideIcon;
}) {
  const { t } = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn("hover:bg-accent! aria-expanded:bg-accent!", className)}
          aria-label={label}
          title={t("coding.panelHeader.more")}
          disabled={disabled || !actions.length}
          onClick={(event) => event.stopPropagation()}
        >
          <TriggerIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        data-menu-kind="row-action"
        onCloseAutoFocus={keepInlineRenameFocus}
        className="w-max min-w-44 whitespace-nowrap"
      >
        {actions.map(renderDropdownAction)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 用自定义触发元素弹出与行尾「…」菜单完全一致的下拉操作菜单（如点击聊天顶栏标题）。 */
export function RowDropdownMenu({
  actions,
  align = "start",
  disabled = false,
  onCloseAutoFocus,
  children,
}: {
  actions: RowAction[];
  align?: "start" | "center" | "end";
  disabled?: boolean;
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled || !actions.length}>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        data-menu-kind="row-action"
        onCloseAutoFocus={(event) => {
          keepInlineRenameFocus(event);
          onCloseAutoFocus?.(event);
        }}
        className="w-max min-w-44 whitespace-nowrap"
      >
        {actions.map(renderDropdownAction)}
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
