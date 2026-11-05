import * as RadixMenu from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  /** 删除这类操作，文字标红，前面自动加一条分割线。 */
  danger?: boolean;
  disabled?: boolean;
}

export interface MenuProps {
  /** 点开菜单的按钮，一般是 ⋯ 图标按钮。 */
  trigger: ReactNode;
  items: MenuItem[];
}

/** 下拉菜单：列表行的 ⋯ 操作。交互交给 Radix（键盘上下选、Esc 关闭），样式按设计稿。 */
export function Menu({ trigger, items }: MenuProps) {
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-44 rounded-md border border-border bg-accent p-1.5 shadow-xl"
        >
          {items.map((item) => (
            <div key={item.label}>
              {item.danger && <RadixMenu.Separator className="my-1 h-px bg-border" />}
              <RadixMenu.Item
                disabled={item.disabled}
                onSelect={item.onSelect}
                className={`cursor-default rounded-sm px-2.5 py-2 text-base outline-none data-disabled:opacity-40 data-highlighted:bg-border ${
                  item.danger ? "text-status-failed" : "text-foreground"
                }`}
              >
                {item.label}
              </RadixMenu.Item>
            </div>
          ))}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
}
