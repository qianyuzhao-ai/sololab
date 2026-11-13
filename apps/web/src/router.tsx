import {
  createRootRoute,
  createRoute,
  createRouter,
  type ErrorComponentProps,
  Outlet,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "./components/ui/button.tsx";
import { trackHistory } from "./lib/history-nav.ts";
import { CodingPage } from "./pages/coding/coding-page.tsx";
import { CodingEditorSettingsPage } from "./pages/settings/coding-settings-page.tsx";
import { GeneralPage } from "./pages/settings/general-page.tsx";
import { SettingsLayout } from "./pages/settings/settings-layout.tsx";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** 打开设置前在哪个页面，关掉设置时回到那里。 */
    settingsReturnTo?: string;
  }
}

/** Coding 工作台一直挂着；设置是盖在它上面的弹窗，关掉以后对话、草稿都还在。 */
function RootLayout() {
  return (
    <>
      <CodingPage />
      <Outlet />
    </>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => null,
});

/** 旧地址：Coding 工作台原来在 /coding。 */
const legacyCodingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/coding",
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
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

function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
      <div className="flex w-full max-w-96 flex-col items-center gap-3 text-center">
        <CircleAlert aria-hidden="true" className="size-6 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">页面遇到了问题</h1>
        <p className="text-sm text-muted-foreground">可以重试加载当前页面。</p>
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
        {detail && (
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
    </main>
  );
}

export const router = createRouter({
  defaultErrorComponent: RouteError,
  routeTree: rootRoute.addChildren([
    indexRoute,
    legacyCodingRoute,
    settingsRoute.addChildren([
      settingsIndexRoute,
      generalRoute,
      codingSettingsRoute,
      codingEditorSettingsRoute,
    ]),
  ]),
});

// 标题栏的前进、后退按钮要知道还能不能走，从一开始就跟踪历史记录。
trackHistory(router.history);

// 让 Link 的 to 参数有类型检查
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
