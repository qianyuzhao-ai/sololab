import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { Button } from "./components/button.tsx";
import { authClient } from "./lib/auth-client.ts";
import { safeRedirect } from "./lib/login-flow.ts";
import { ConnectionPage } from "./pages/connection-page.tsx";
import { LoginPage } from "./pages/login-page.tsx";
import { VerifyPage } from "./pages/verify-page.tsx";

const rootRoute = createRootRoute({ component: Outlet });

/** 登录页的地址参数：登录后要回到哪里。 */
type LoginSearch = { redirect?: string };
const readRedirect = (search: Record<string, unknown>): LoginSearch => ({
  redirect: typeof search.redirect === "string" ? search.redirect : undefined,
});

/** 已经登录了还打开登录页，直接送回去。 */
async function skipIfSignedIn(search: LoginSearch) {
  const { data } = await authClient.getSession();
  if (data) throw redirect({ href: safeRedirect(search.redirect) });
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: readRedirect,
  beforeLoad: ({ search }) => skipIfSignedIn(search),
  component: function LoginRoute() {
    const { redirect } = loginRoute.useSearch();
    return <LoginPage redirect={redirect} />;
  },
});

const verifyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login/verify",
  validateSearch: (search: Record<string, unknown>): LoginSearch & { email: string } => ({
    ...readRedirect(search),
    email: typeof search.email === "string" ? search.email : "",
  }),
  beforeLoad: async ({ search }) => {
    if (!search.email) throw redirect({ to: "/login", search: { redirect: search.redirect } });
    await skipIfSignedIn(search);
  },
  component: function VerifyRoute() {
    const { email, redirect } = verifyRoute.useSearch();
    return <VerifyPage email={email} redirect={redirect} />;
  },
});

/** 登录后才能看的页面都挂在这下面。没登录就去登录页，登录完再回来。 */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async ({ location }) => {
    const { data } = await authClient.getSession();
    if (!data) throw redirect({ to: "/login", search: { redirect: location.href } });
    return { session: data };
  },
  component: function AppLayout() {
    const { session } = appRoute.useRouteContext();
    const router = useRouter();
    return (
      <div className="mx-auto max-w-[880px] px-4 pb-12">
        <header className="flex items-center gap-2.5 border-b border-border py-4">
          <Link to="/" className="font-bold text-fg no-underline">
            SoloLab
          </Link>
          <span className="rounded-sm border border-border px-1.5 text-caption text-fg-muted">
            P0 骨架
          </span>
          <span className="ml-auto text-footnote text-fg-muted">{session.user.email}</span>
          <Button
            variant="ghost"
            onClick={async () => {
              await authClient.signOut();
              await router.invalidate();
            }}
          >
            退出登录
          </Button>
        </header>
        <main className="pt-6">
          <Outlet />
        </main>
      </div>
    );
  },
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  component: () => <ConnectionPage agentId="dev-agent" />,
});

const agentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/agents/$agentId",
  component: function AgentRoute() {
    const { agentId } = agentRoute.useParams();
    return <ConnectionPage agentId={agentId} />;
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    loginRoute,
    verifyRoute,
    appRoute.addChildren([indexRoute, agentRoute]),
  ]),
});

// 让 Link 的 to 参数有类型检查
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
