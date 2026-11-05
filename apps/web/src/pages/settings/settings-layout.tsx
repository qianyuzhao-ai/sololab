import { Link, Outlet } from "@tanstack/react-router";
import { ChevronLeftIcon } from "../../components/icons.tsx";

/** 设置页的外壳：左边导航，右边内容。跟设计稿一致。 */
export function SettingsLayout() {
  return (
    <div className="flex min-h-dvh">
      <nav
        aria-label="设置"
        className="flex w-[280px] shrink-0 flex-col gap-0.5 bg-bg-sidebar px-3 pt-4"
      >
        <Link
          to="/"
          className="flex items-center gap-1 rounded-full py-2 pr-3 pl-2 text-fg-muted no-underline hover:bg-surface hover:text-fg"
        >
          <ChevronLeftIcon />
          返回
        </Link>
        <h2 className="m-0 px-3 pt-4 pb-3 text-headline font-semibold">设置</h2>
        <NavItem to="/settings/providers">模型 Provider</NavItem>
        <NavItem to="/settings/agents">Agent</NavItem>
        <NavItem to="/settings/profile">关于你</NavItem>
        <NavItem to="/settings/customize">自定义</NavItem>
        <NavItem to="/settings/usage">用量</NavItem>
        <span className="px-3 py-2 text-fg-muted opacity-60">账号（即将支持）</span>
      </nav>
      <main className="flex min-w-0 flex-1 justify-center px-6 pt-16 pb-12">
        <div className="w-full max-w-[680px]">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

function NavItem({
  to,
  children,
}: {
  to:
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
      className="rounded-md px-3 py-2 text-fg-muted no-underline hover:bg-surface"
      activeProps={{ className: "bg-surface-2 text-fg" }}
    >
      {children}
    </Link>
  );
}
