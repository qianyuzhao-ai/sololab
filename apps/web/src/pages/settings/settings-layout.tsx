import { Link, Outlet, useLocation, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { X } from "lucide-react";
import {
  createContext,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Dialog } from "../../components/dialog.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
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
import { TooltipProvider } from "../../components/ui/tooltip.tsx";

export type SettingsRoutePath =
  | "/settings/general"
  | "/settings/screenshot"
  | "/settings/ai"
  | "/settings/memory"
  | "/settings/coding/general"
  | "/settings/coding/editor"
  | "/settings/coding/usage"
  | "/settings/coding/archived";

type UnsavedGuardState = {
  dirty: boolean;
  message: string;
};

type PendingLeave = { kind: "close" } | { kind: "navigate"; to: SettingsRoutePath };

const SettingsGuardContext = createContext<((state: UnsavedGuardState | null) => void) | null>(
  null,
);

/**
 * 注册当前设置页的未保存改动守卫。
 * 只要 dirty 为 true，点击关闭弹窗或切去左侧其他设置页时都会先弹确认框，防止手滑丢改动。
 */
export function useSettingsUnsavedGuard(
  dirty: boolean,
  message = "当前页面有未保存的改动，确定放弃并离开吗？",
) {
  const setGuard = useContext(SettingsGuardContext);
  useEffect(() => {
    if (!setGuard) return;
    setGuard(dirty ? { dirty: true, message } : null);
    return () => setGuard(null);
  }, [dirty, message, setGuard]);
}

/** 只接受站内路径，避免把外部地址当成返回位置。 */
function safeReturnTo(value: string | undefined): string {
  return value?.startsWith("/") && !value.startsWith("//") && !value.startsWith("/settings")
    ? value
    : "/";
}

/** 设置弹窗：左边 8 项导航，右边内容独立滚动。关掉时回到打开设置前的页面。 */
export function SettingsLayout() {
  const navigate = useNavigate();
  // 切换设置页用的是 replace，不带 state，所以第一次打开时就把返回位置记下来。
  const opener = useLocation({ select: (location) => location.state.settingsReturnTo });
  const pathname = useLocation({ select: (location) => location.pathname });
  const hash = useLocation({ select: (location) => location.hash });
  const returnTo = useRef(safeReturnTo(opener));
  const scrollRef = useRef<HTMLDivElement>(null);

  const [guard, setGuard] = useState<UnsavedGuardState | null>(null);
  const [pendingLeave, setPendingLeave] = useState<PendingLeave | null>(null);

  useEffect(() => {
    // 切换页面且没带锚点跳转时自动回顶，避免带着上一页的滚动位置进新页面。
    if (pathname && !hash && !window.location.hash) {
      scrollRef.current?.scrollTo({ top: 0 });
    }
  }, [hash, pathname]);

  const performClose = () => {
    setGuard(null);
    void navigate({ href: returnTo.current });
  };

  const handleOpenChange = (open: boolean) => {
    if (open) return;
    if (guard?.dirty) {
      setPendingLeave({ kind: "close" });
      return;
    }
    performClose();
  };

  const handleNavAttempt = (event: MouseEvent<HTMLAnchorElement>, to: SettingsRoutePath) => {
    if (!guard?.dirty) return;
    event.preventDefault();
    setPendingLeave({ kind: "navigate", to });
  };

  const handleConfirmDiscard = () => {
    const action = pendingLeave;
    setPendingLeave(null);
    setGuard(null);
    if (!action) return;
    if (action.kind === "close") {
      void navigate({ href: returnTo.current });
      return;
    }
    void navigate({ to: action.to, replace: true });
  };

  return (
    <TooltipProvider>
      <SettingsGuardContext value={setGuard}>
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
          onOpenChange={handleOpenChange}
          sidebar={
            <SidebarProvider className="contents">
              <nav
                aria-label="偏好设置"
                data-surface="sidebar"
                className="flex shrink-0 flex-col gap-1 bg-sidebar px-3 pt-10 pb-3 sm:w-56"
              >
                <h2 className="m-0 px-0 pb-3 text-2xl font-semibold">偏好设置</h2>
                <div className="flex gap-4 overflow-auto sm:flex-col sm:gap-6">
                  <NavGroup title="个人">
                    <NavItem to="/settings/general" onAttemptLeave={handleNavAttempt}>
                      外观与使用
                    </NavItem>
                    <NavItem to="/settings/screenshot" onAttemptLeave={handleNavAttempt}>
                      截屏
                    </NavItem>
                    <NavItem to="/settings/ai" onAttemptLeave={handleNavAttempt}>
                      AI 模型
                    </NavItem>
                    <NavItem to="/settings/memory" onAttemptLeave={handleNavAttempt}>
                      记忆
                    </NavItem>
                  </NavGroup>
                  <div aria-hidden="true" className="my-1 w-px shrink-0 bg-border sm:hidden" />
                  <NavGroup title="Coding">
                    <NavItem to="/settings/coding/general" onAttemptLeave={handleNavAttempt}>
                      通用偏好
                    </NavItem>
                    <NavItem to="/settings/coding/editor" onAttemptLeave={handleNavAttempt}>
                      ACP Agent
                    </NavItem>
                    <NavItem to="/settings/coding/usage" onAttemptLeave={handleNavAttempt}>
                      用量
                    </NavItem>
                    <NavItem to="/settings/coding/archived" onAttemptLeave={handleNavAttempt}>
                      已归档对话
                    </NavItem>
                  </NavGroup>
                </div>
              </nav>
            </SidebarProvider>
          }
        >
          <div
            ref={scrollRef}
            className="flex min-h-0 min-w-0 flex-1 justify-center overflow-y-auto overscroll-contain bg-background px-6 pt-8 pb-6 sm:px-8"
          >
            <div className="w-full max-w-none">
              <Outlet />
            </div>
          </div>
        </Dialog>

        <AlertDialog
          open={Boolean(pendingLeave)}
          onOpenChange={(open) => {
            if (!open) setPendingLeave(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>放弃未保存的改动？</AlertDialogTitle>
              <AlertDialogDescription>
                {guard?.message ?? "当前页面有未保存的改动，离开后这些更改将会丢失。"}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>继续编辑</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={handleConfirmDiscard}>
                放弃并离开
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingsGuardContext>
    </TooltipProvider>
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
  onAttemptLeave,
}: {
  to: SettingsRoutePath;
  children: string;
  onAttemptLeave: (event: MouseEvent<HTMLAnchorElement>, to: SettingsRoutePath) => void;
}) {
  const matchRoute = useMatchRoute();
  const isActive = Boolean(matchRoute({ to, fuzzy: true }));
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        className="whitespace-nowrap px-3 text-foreground no-underline hover:text-foreground data-active:text-foreground"
      >
        <Link
          to={to}
          replace
          onClick={(event) => {
            if (!isActive) onAttemptLeave(event, to);
          }}
        >
          {children}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
