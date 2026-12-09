import { Ellipsis, Maximize2, Minimize2, X } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { SidebarHeader } from "../../components/ui/sidebar.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { useShell } from "../app-shell.tsx";

export type CodingPanelControls = {
  expanded: boolean;
  titlebar?: HTMLDivElement | null;
  onToggleExpand: () => void;
  onClose: () => void;
};

export function CodingPanelHeader({
  title,
  titlebar,
  closeLabel,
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
  const { t } = useT();
  const { sidebarOpen } = useShell();
  const resolvedCloseLabel = closeLabel ?? t("coding.panelHeader.close", { title });
  const ExpandIcon = expanded ? Minimize2 : Maximize2;
  const expandLabel = expanded
    ? t("coding.panelHeader.exitFullscreen")
    : t("coding.panelHeader.fullscreen");
  const compactHeader = !expanded && sidebarOpen;
  const avoidTrafficLights = expanded && isDesktop && !titlebar;
  const header = (
    <SidebarHeader
      data-drag-region={titlebar || expanded ? "" : undefined}
      className={cn(
        "shrink-0 flex-row items-center justify-between gap-1.5 pr-2.5",
        avoidTrafficLights ? "pl-20" : "pl-2",
        compactHeader ? "h-9 pt-1 pb-1" : "h-11 py-0",
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {tabs ?? <h2 className="min-w-0 truncate text-[13px] font-medium">{title}</h2>}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        {actions}
        {menu && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t("coding.panelHeader.moreAria", { title })}
                title={t("coding.panelHeader.more")}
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
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground"
          aria-label={expandLabel}
          title={expandLabel}
          onClick={onToggleExpand}
        >
          <ExpandIcon aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground"
          aria-label={resolvedCloseLabel}
          title={resolvedCloseLabel}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    </SidebarHeader>
  );
  return titlebar ? createPortal(header, titlebar) : header;
}
