import { createRootRoute, createRoute, createRouter, Link, Outlet } from "@tanstack/react-router";
import { ConnectionPage } from "./pages/connection-page.tsx";

const rootRoute = createRootRoute({
  component: () => (
    <div className="mx-auto max-w-[880px] px-4 pb-12">
      <header className="flex items-center gap-2.5 border-b border-border py-4">
        <Link to="/" className="font-bold text-fg no-underline">
          SoloLab
        </Link>
        <span className="rounded-sm border border-border px-1.5 text-caption text-fg-muted">
          P0 骨架
        </span>
      </header>
      <main className="pt-6">
        <Outlet />
      </main>
    </div>
  ),
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => <ConnectionPage agentId="dev-agent" />,
});

const agentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/agents/$agentId",
  component: function AgentRoute() {
    const { agentId } = agentRoute.useParams();
    return <ConnectionPage agentId={agentId} />;
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, agentRoute]),
});

// 让 Link 的 to 参数有类型检查
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
