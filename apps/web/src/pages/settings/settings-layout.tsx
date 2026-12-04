import { Link, Outlet, useLocation, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import { DialogClose } from "../../components/ui/dialog.tsx";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "../../components/ui/sidebar.tsx";

/** 只接受站内路径，避免把外部地址当成返回位置。 */
function safeReturnTo(value: string | undefined): string {
  return value?.startsWith("/") && !value.startsWith("//") && !value.startsWith("/settings")
    ? value
    : "/";
}

/** 设置弹窗：左边导航，右边内容独立滚动。关掉时回到打开设置前的页面。 */
export function SettingsLayout() {
  const navigate = useNavigate();
  // 切换设置页用的是 replace，不带 state，所以第一次打开时就把返回位置记下来。
  const opener = useLocation({ select: (location) => location.state.settingsReturnTo });
  const returnTo = useRef(safeReturnTo(opener));
  const onClose = () => navigate({ href: returnTo.current });
  return (
    <Dialog
      open
      size="l"
      title="偏好设置"
      description="管理个人偏好和 Coding 工作台设置。"
      closeControl={
        <DialogClose asChild>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="关闭偏好设置"
            className="group absolute top-2 left-2 z-10 rounded-full hover:bg-transparent"
          >
            <span className="grid size-3.5 place-items-center rounded-full bg-destructive text-white">
              <X
                aria-hidden="true"
                className="size-2.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
              />
            </span>
          </Button>
        </DialogClose>
      }
      onOpenChange={(open) => !open && onClose()}
      sidebar={
        <SidebarProvider className="contents">
          <nav
            aria-label="偏好设置"
            data-surface="sidebar"
            className="flex shrink-0 flex-col gap-1 bg-sidebar px-3 pt-10 pb-3 sm:w-56"
          >
            <h2 className="m-0 px-0 pb-3 text-2xl font-semibold">偏好设置</h2>
            <div className="flex gap-6 overflow-auto sm:flex-col">
              <NavGroup title="个人">
                <NavItem to="/settings/general">外观与使用</NavItem>
                <NavItem to="/settings/voice">语音输入</NavItem>
                <NavItem to="/settings/memory">记忆</NavItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    disabled
                    className="whitespace-nowrap px-3 text-muted-foreground"
                  >
                    账号 · 即将支持
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </NavGroup>
              <NavGroup title="Coding">
                <NavItem to="/settings/coding/editor">ACP Agent</NavItem>
                <NavItem to="/settings/coding/usage">用量</NavItem>
                <NavItem to="/settings/coding/archived">已归档对话</NavItem>
              </NavGroup>
              <NavGroup title="笔记">
                <NavItem to="/settings/notes/ai">AI</NavItem>
              </NavGroup>
            </div>
          </nav>
        </SidebarProvider>
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 justify-center overflow-y-auto overscroll-contain bg-background px-6 pt-8 pb-6 sm:px-8">
        <div className="w-full max-w-none">
          <Outlet />
        </div>
      </div>
    </Dialog>
  );
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SidebarGroup role="group" aria-label={title} className="w-auto shrink-0 gap-1 p-0">
      <SidebarGroupLabel asChild className="h-auto px-3 text-muted-foreground">
        <h3>{title}</h3>
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="flex-row gap-1 sm:flex-col">{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function NavItem({
  to,
  children,
}: {
  to:
    | "/settings/general"
    | "/settings/voice"
    | "/settings/memory"
    | "/settings/coding/editor"
    | "/settings/coding/usage"
    | "/settings/coding/archived"
    | "/settings/notes/ai";
  children: string;
}) {
  const matchRoute = useMatchRoute();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={Boolean(matchRoute({ to, fuzzy: true }))}
        className="whitespace-nowrap px-3 text-foreground no-underline hover:text-foreground data-active:text-foreground"
      >
        <Link to={to} replace>
          {children}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
