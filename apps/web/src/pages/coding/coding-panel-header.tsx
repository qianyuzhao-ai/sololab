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
import { useT } from "../../lib/i18n/index.ts";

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
  const resolvedCloseLabel = closeLabel ?? t("coding.panelHeader.close", { title });
  const ExpandIcon = expanded ? Minimize2 : Maximize2;
  const expandLabel = expanded
    ? t("coding.panelHeader.exitFullscreen")
    : t("coding.panelHeader.fullscreen");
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
                  size="icon"
                  variant="ghost"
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
            size="icon"
            variant="ghost"
            aria-label={expandLabel}
            title={expandLabel}
            onClick={onToggleExpand}
          >
            <ExpandIcon aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={resolvedCloseLabel}
            title={resolvedCloseLabel}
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
