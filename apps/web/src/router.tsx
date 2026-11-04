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
import { accountApi } from "./lib/api.ts";
import { authClient } from "./lib/auth-client.ts";
import { safeRedirect } from "./lib/login-flow.ts";
import { onboardingStart } from "./lib/onboarding.ts";
import { ConnectionPage } from "./pages/connection-page.tsx";
import { LoginPage } from "./pages/login-page.tsx";
import { AgentStepPage } from "./pages/onboarding/agent-page.tsx";
import { DonePage } from "./pages/onboarding/done-page.tsx";
import { ProfileStepPage } from "./pages/onboarding/profile-page.tsx";
import { ProviderStepPage } from "./pages/onboarding/provider-page.tsx";
import { WelcomePage } from "./pages/onboarding/welcome-page.tsx";
import { ProvidersPage } from "./pages/settings/providers-page.tsx";
import { SettingsLayout } from "./pages/settings/settings-layout.tsx";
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
  component: Outlet,
});

/** 调试页的外壳：顶栏（邮箱、设置、退出登录）+ 内容。正式的主对话页做出来后换掉。 */
const devLayoutRoute = createRoute({
  getParentRoute: () => appRoute,
  id: "dev",
  // 引导没做完（还没有主 agent），先去引导页，从缺的那一步接着走。
  beforeLoad: async () => {
    const { onboarding } = await accountApi.me();
    if (!onboarding.primaryAgentId) throw redirect({ to: onboardingStart(onboarding) });
    return { primaryAgentId: onboarding.primaryAgentId };
  },
  component: function DevLayout() {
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
          <Link
            to="/settings/providers"
            className="rounded-full px-4 py-2 text-fg no-underline hover:bg-surface-2"
          >
            设置
          </Link>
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

/** 引导页。已经做完的（有主 agent）再打开，送回首页；完成页除外，刚做完要看到它。 */
const onboardingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/onboarding",
  beforeLoad: async ({ location }) => {
    const { onboarding } = await accountApi.me();
    const isDone = location.pathname === "/onboarding/done";
    if (onboarding.primaryAgentId && !isDone) throw redirect({ to: "/" });
    if (!onboarding.primaryAgentId && isDone) throw redirect({ to: onboardingStart(onboarding) });
    if (location.pathname === "/onboarding" || location.pathname === "/onboarding/") {
      throw redirect({ to: onboardingStart(onboarding) });
    }
  },
  component: Outlet,
});

const onboardingPages = [
  createRoute({ getParentRoute: () => onboardingRoute, path: "/welcome", component: WelcomePage }),
  createRoute({
    getParentRoute: () => onboardingRoute,
    path: "/provider",
    component: ProviderStepPage,
  }),
  createRoute({
    getParentRoute: () => onboardingRoute,
    path: "/profile",
    component: ProfileStepPage,
  }),
  createRoute({ getParentRoute: () => onboardingRoute, path: "/agent", component: AgentStepPage }),
  createRoute({ getParentRoute: () => onboardingRoute, path: "/done", component: DonePage }),
];

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/settings",
  component: SettingsLayout,
});

/** /settings 直接进第一项。 */
const settingsIndexRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/settings/providers" });
  },
});

const providersRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/providers",
  component: ProvidersPage,
});

const indexRoute = createRoute({
  getParentRoute: () => devLayoutRoute,
  path: "/",
  component: function IndexRoute() {
    const { primaryAgentId } = devLayoutRoute.useRouteContext();
    return <ConnectionPage agentId={primaryAgentId} />;
  },
});

const agentRoute = createRoute({
  getParentRoute: () => devLayoutRoute,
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
    appRoute.addChildren([
      devLayoutRoute.addChildren([indexRoute, agentRoute]),
      settingsRoute.addChildren([settingsIndexRoute, providersRoute]),
      onboardingRoute.addChildren(onboardingPages),
    ]),
  ]),
});

// 让 Link 的 to 参数有类型检查
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
