import {
  createRootRoute,
  createRoute,
  createRouter,
  type ErrorComponentProps,
  Link,
  Outlet,
  redirect,
  useLocation,
  useRouter,
} from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "./components/ui/button.tsx";
import { accountApi } from "./lib/api.ts";
import { authClient } from "./lib/auth-client.ts";
import { trackHistory } from "./lib/history-nav.ts";
import { safeRedirect } from "./lib/login-flow.ts";
import { onboardingStart } from "./lib/onboarding.ts";
import { UserEventsProvider } from "./lib/use-user-events.tsx";
import { WorkspaceLayout } from "./pages/chat/workspace-layout.tsx";
import { CodingPage } from "./pages/coding/coding-page.tsx";
import { ConnectionPage } from "./pages/connection-page.tsx";
import { CenteredPage, LoginPage } from "./pages/login-page.tsx";
import { AgentStepPage } from "./pages/onboarding/agent-page.tsx";
import { DonePage } from "./pages/onboarding/done-page.tsx";
import { ProfileStepPage } from "./pages/onboarding/profile-page.tsx";
import { ProviderStepPage } from "./pages/onboarding/provider-page.tsx";
import { WelcomePage } from "./pages/onboarding/welcome-page.tsx";
import { AgentEditPage } from "./pages/settings/agent-edit-page.tsx";
import { AgentsPage } from "./pages/settings/agents-page.tsx";
import { CodingEditorSettingsPage } from "./pages/settings/coding-settings-page.tsx";
import { CustomizePage, type CustomizeTab } from "./pages/settings/customize-page.tsx";
import { GeneralPage } from "./pages/settings/general-page.tsx";
import { PricesPage } from "./pages/settings/prices-page.tsx";
import { ProfileSettingsPage } from "./pages/settings/profile-settings-page.tsx";
import { ProviderDetailPage } from "./pages/settings/provider-detail-page.tsx";
import { ProviderModelPage } from "./pages/settings/provider-model-page.tsx";
import { ProvidersPage } from "./pages/settings/providers-page.tsx";
import { SettingsLayout } from "./pages/settings/settings-layout.tsx";
import { UsagePage } from "./pages/settings/usage-page.tsx";
import { VerifyPage } from "./pages/verify-page.tsx";

declare module "@tanstack/react-router" {
  interface HistoryState {
    settingsReturnTo?: string;
  }
}

function RootLayout() {
  const location = useLocation();
  const inCoding = location.pathname === "/coding" || location.pathname === "/coding/";
  const inSettings = location.pathname.startsWith("/settings");
  const codingBackground = useRef(false);
  const showCoding =
    inCoding ||
    (inSettings &&
      (codingBackground.current ||
        /^\/coding\/?(?:[?#]|$)/.test(location.state.settingsReturnTo ?? "")));
  useLayoutEffect(() => {
    codingBackground.current = Boolean(showCoding);
  }, [showCoding]);

  return (
    <>
      {showCoding && <CodingPage />}
      <Outlet />
    </>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });
const codingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/coding",
  component: () => null,
});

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
  // 登录后的页面共用一条到 UserDO 的事件连接。
  component: () => {
    const { session } = appRoute.useRouteContext();
    return (
      <UserEventsProvider owner={session.user.id}>
        <Outlet />
      </UserEventsProvider>
    );
  },
});

/** 引导做完以后才能进的页面（对话、调试）。没做完（还没有主 agent）先去引导页缺的那一步。 */
const mainRoute = createRoute({
  getParentRoute: () => appRoute,
  id: "main",
  beforeLoad: async () => {
    const { onboarding } = await accountApi.me();
    if (!onboarding.primaryAgentId) throw redirect({ to: onboardingStart(onboarding) });
    return { primaryAgentId: onboarding.primaryAgentId };
  },
  component: function MainRoute() {
    const { primaryAgentId } = mainRoute.useRouteContext();
    return <WorkspaceLayout primaryAgentId={primaryAgentId} />;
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
  getParentRoute: () => mainRoute,
  path: "/settings",
  component: SettingsLayout,
});

/** /settings 直接进第一项。 */
const settingsIndexRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/settings/general" });
  },
});

const generalRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/general",
  component: GeneralPage,
});

const codingSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/coding",
  beforeLoad: () => {
    throw redirect({ to: "/settings/coding/editor" });
  },
});

const codingEditorSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/coding/editor",
  component: CodingEditorSettingsPage,
});

const providersRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/providers",
  component: ProvidersPage,
});

const providerDetailRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/providers/$providerId",
  validateSearch: (s: Record<string, unknown>): { tab: "connection" | "models" } => ({
    tab: s.tab === "models" ? "models" : "connection",
  }),
  component: function ProviderDetailRoute() {
    const { providerId } = providerDetailRoute.useParams();
    const { tab } = providerDetailRoute.useSearch();
    return <ProviderDetailPage providerId={providerId} tab={tab} />;
  },
});
const providerModelRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/providers/$providerId/models/$modelId",
  validateSearch: (s: Record<string, unknown>): { tab: "overview" | "prices" | "source" } => ({
    tab: s.tab === "prices" || s.tab === "source" ? s.tab : "overview",
  }),
  component: function ProviderModelRoute() {
    const { providerId, modelId } = providerModelRoute.useParams();
    const { tab } = providerModelRoute.useSearch();
    return (
      <ProviderModelPage
        key={`${providerId}:${modelId}`}
        providerId={providerId}
        modelId={modelId}
        tab={tab}
      />
    );
  },
});

const agentsSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/agents",
  component: AgentsPage,
});

const newAgentRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/agents/new",
  component: () => <AgentEditPage />,
});

const editAgentRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/agents/$agentId",
  component: function EditAgentRoute() {
    const { agentId } = editAgentRoute.useParams();
    return <AgentEditPage key={agentId} agentId={agentId} />;
  },
});

const profileSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/profile",
  component: ProfileSettingsPage,
});
const usageRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/usage",
  component: UsagePage,
});
/** 设置 → 自定义（Skill / MCP 两栏）。默认进 MCP：Skill 还是占位，先进去没东西看。 */
const customizeRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/customize",
  validateSearch: (search: Record<string, unknown>): { tab?: CustomizeTab } => ({
    tab: search.tab === "skill" || search.tab === "mcp" ? search.tab : undefined,
  }),
  component: function CustomizeRoute() {
    const { tab } = customizeRoute.useSearch();
    return <CustomizePage tab={tab ?? "mcp"} />;
  },
});
const pricesRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/providers/$providerId/prices",
  component: function PricesRoute() {
    const { providerId } = pricesRoute.useParams();
    return <PricesPage key={providerId} providerId={providerId} />;
  },
});

/** 首页：跟主 agent 对话。 */
const indexRoute = createRoute({
  getParentRoute: () => mainRoute,
  path: "/",
  component: () => null,
});

const agentRoute = createRoute({
  getParentRoute: () => mainRoute,
  path: "/agents/$agentId",
  validateSearch: (search: Record<string, unknown>): { task?: string } => ({
    task: typeof search.task === "string" && search.task.trim() ? search.task : undefined,
  }),
  component: () => null,
});

/** 连接调试页：看握手、心跳和收发的原始消息。从侧栏账号菜单进。 */
const debugRoute = createRoute({
  getParentRoute: () => mainRoute,
  path: "/debug/connection",
  component: function DebugRoute() {
    const { primaryAgentId } = mainRoute.useRouteContext();
    return (
      <div className="mx-auto max-w-[880px] px-4 pt-6 pb-12">
        <Link to="/" className="text-sm text-primary">
          ← 回到对话
        </Link>
        <div className="pt-4">
          <ConnectionPage agentId={primaryAgentId} />
        </div>
      </div>
    );
  },
});

function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const networkError =
    error instanceof TypeError && /load failed|failed to fetch|networkerror/i.test(error.message);
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return (
    <CenteredPage windowTitle="SoloLab">
      <div className="flex w-full max-w-96 flex-col items-center gap-3 text-center">
        <CircleAlert aria-hidden="true" className="size-6 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">
          {networkError ? "暂时无法连接 SoloLab" : "页面遇到了问题"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {networkError ? "请确认服务已启动或网络可用，然后重试。" : "可以重试加载当前页面。"}
        </p>
        <Button
          type="button"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            try {
              await router.invalidate();
              reset();
            } finally {
              setRetrying(false);
            }
          }}
        >
          {retrying ? "正在重试…" : "重试"}
        </Button>
        {!networkError && detail && (
          <details className="w-full rounded-lg border border-border text-left text-sm">
            <summary className="cursor-pointer px-3 py-2 text-muted-foreground">错误详情</summary>
            <pre
              data-selectable
              className="max-h-48 overflow-auto border-t border-border px-3 py-2 text-xs break-all whitespace-pre-wrap"
            >
              {detail}
            </pre>
          </details>
        )}
      </div>
    </CenteredPage>
  );
}

export const router = createRouter({
  defaultErrorComponent: RouteError,
  routeTree: rootRoute.addChildren([
    loginRoute,
    verifyRoute,
    codingRoute,
    appRoute.addChildren([
      mainRoute.addChildren([
        indexRoute,
        agentRoute,
        debugRoute,
        settingsRoute.addChildren([
          settingsIndexRoute,
          generalRoute,
          codingSettingsRoute,
          codingEditorSettingsRoute,
          providersRoute,
          providerDetailRoute,
          providerModelRoute,
          agentsSettingsRoute,
          newAgentRoute,
          editAgentRoute,
          profileSettingsRoute,
          usageRoute,
          pricesRoute,
          customizeRoute,
        ]),
      ]),
      onboardingRoute.addChildren(onboardingPages),
    ]),
  ]),
});

// 让 Link 的 to 参数有类型检查
// 标题栏的前进、后退按钮要知道还能不能走，从一开始就跟踪历史记录。
trackHistory(router.history);

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
