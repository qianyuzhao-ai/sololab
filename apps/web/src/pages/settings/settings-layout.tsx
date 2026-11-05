import { Link, Outlet } from "@tanstack/react-router";
import { Dialog } from "../../components/dialog.tsx";
import { useCloseSettings } from "../chat/workspace-layout.tsx";

/** 设置弹窗：左边导航，右边内容独立滚动。 */
export function SettingsLayout() {
  const onClose = useCloseSettings();
  return (
    <Dialog
      open
      size="l"
      title="偏好设置"
      description="管理模型 Provider、Agent、个人信息、自定义能力和用量。"
      onOpenChange={(open) => !open && onClose()}
      sidebar={
        <nav
          aria-label="偏好设置"
          className="flex shrink-0 flex-col gap-1 bg-sidebar px-3 pt-7 pb-3 sm:w-56"
        >
          <h2 className="m-0 px-0 pb-3 text-2xl font-semibold">偏好设置</h2>
          <div className="flex gap-1 overflow-x-auto sm:flex-col">
            <NavItem to="/settings/general">常规</NavItem>
            <NavItem to="/settings/providers">模型配置</NavItem>
            <NavItem to="/settings/agents">Agent</NavItem>
            <NavItem to="/settings/customize">自定义</NavItem>
            <NavItem to="/settings/profile">关于你</NavItem>
            <NavItem to="/settings/usage">用量</NavItem>
            <span className="shrink-0 whitespace-nowrap px-3 py-2 text-muted-foreground opacity-60">
              账号 · 即将支持
            </span>
          </div>
        </nav>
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

function NavItem({
  to,
  children,
}: {
  to:
    | "/settings/general"
    | "/settings/providers"
    | "/settings/agents"
    | "/settings/profile"
    | "/settings/customize"
    | "/settings/usage";
  children: string;
}) {
  return (
    <Link
      to={to}
      replace
      className="shrink-0 whitespace-nowrap rounded-md px-3 py-2 text-muted-foreground no-underline hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
      activeProps={{ className: "bg-accent text-foreground" }}
    >
      {children}
    </Link>
  );
}
