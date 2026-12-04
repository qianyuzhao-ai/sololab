import { Ellipsis, Maximize2, Minimize2, X } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { Separator } from "../../components/ui/separator.tsx";
import { SidebarHeader } from "../../components/ui/sidebar.tsx";

export type CodingPanelControls = {
  expanded: boolean;
  titlebar?: HTMLDivElement | null;
  onToggleExpand: () => void;
  onClose: () => void;
};

export function CodingPanelHeader({
  title,
  titlebar,
  closeLabel = `关闭${title}`,
  tabs,
  actions,
  menu,
  expanded,
  onToggleExpand,
  onClose,
}: CodingPanelControls & {
  title: string;
  closeLabel?: string;
  tabs?: ReactNode;
  /** 放在「更多」按钮左边的面板专属按钮。 */
  actions?: ReactNode;
  menu?: ReactNode;
}) {
  const ExpandIcon = expanded ? Minimize2 : Maximize2;
  const expandLabel = expanded ? "退出全屏" : "全屏";
  const header = (
    <>
      <SidebarHeader
        data-drag-region={titlebar ? "" : undefined}
        className="h-11 shrink-0 flex-row items-center justify-between gap-1 px-3 py-0"
      >
        <div className="flex min-w-0 items-center gap-2">
          {tabs ?? <h2 className="min-w-0 truncate text-sm font-medium">{title}</h2>}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {actions}
          {menu && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`${title}更多操作`}
                  title="更多"
                >
                  <Ellipsis aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-max">
                {menu}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={expandLabel}
            title={expandLabel}
            onClick={onToggleExpand}
          >
            <ExpandIcon aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </SidebarHeader>
      <Separator />
    </>
  );
  return titlebar ? createPortal(header, titlebar) : header;
}
