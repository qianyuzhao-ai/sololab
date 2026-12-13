import { Ellipsis } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { SidebarHeader } from "../../components/ui/sidebar.tsx";
import { useT } from "../../lib/i18n/index.ts";

export type CodingPanelControls = {
  titlebar?: HTMLDivElement | null;
};

/** 供右侧栏顶栏注入常驻最右端操作（如固定在窗口右上角的右侧栏收起开关）。 */
export const CodingPanelTrailingContext = createContext<ReactNode>(null);

export function CodingPanelHeader({
  title,
  titlebar,
  tabs,
  actions,
  menu,
}: CodingPanelControls & {
  title: string;
  tabs?: ReactNode;
  /** 放在「更多」按钮左边的面板专属按钮。 */
  actions?: ReactNode;
  menu?: ReactNode;
}) {
  const { t } = useT();
  const trailing = useContext(CodingPanelTrailingContext);
  const header = (
    <SidebarHeader
      data-drag-region=""
      className="h-10 shrink-0 flex-row items-center justify-between gap-1.5 pt-0 pr-2.5 pb-2.5 pl-2"
    >
      <div className="flex min-w-0 items-center gap-1.5" data-no-drag>
        {tabs ?? <h2 className="min-w-0 truncate text-[13px] font-medium">{title}</h2>}
      </div>
      {(actions || menu || trailing) && (
        <div className="ml-auto flex shrink-0 items-center gap-0.5" data-no-drag>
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
          {trailing}
        </div>
      )}
    </SidebarHeader>
  );
  return titlebar ? createPortal(header, titlebar) : header;
}
