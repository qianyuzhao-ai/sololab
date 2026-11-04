import { createRootRoute, createRoute, createRouter, Link, Outlet } from "@tanstack/react-router";
import { ConnectionPage } from "./pages/connection-page.tsx";

const rootRoute = createRootRoute({
  component: () => (
    <div className="app">
      <header className="app-header">
        <Link to="/" className="brand">
          SoloLab
        </Link>
        <span className="tag">P0 骨架</span>
      </header>
      <main className="app-main">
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
