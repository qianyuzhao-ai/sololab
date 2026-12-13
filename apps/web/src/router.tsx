import {
  createRootRoute,
  createRoute,
  createRouter,
  type ErrorComponentProps,
  Outlet,
  redirect,
  useLocation,
  useRouter,
} from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LaunchSplash } from "./components/launch-splash.tsx";
import { Button } from "./components/ui/button.tsx";
import { useT } from "./lib/i18n/index.ts";
import {
  computeRemainingSplashMs,
  LAUNCH_SPLASH_TIMING,
  type LaunchSplashPhase,
  type LaunchSplashStage,
  shouldShowInitialLaunchSplash,
} from "./lib/launch-splash.ts";
import { isDesktop } from "./lib/platform.ts";
import { AppShell, useActiveModule } from "./pages/app-shell.tsx";
import { CanvasPage } from "./pages/canvas/canvas-page.tsx";
import { CodingPage } from "./pages/coding/coding-page.tsx";
import { NotesPage } from "./pages/notes/notes-page.tsx";
import { AboutPage } from "./pages/settings/about-page.tsx";
import { AISettingsPage } from "./pages/settings/ai-settings-page.tsx";
import { CodingArchivedSettingsPage } from "./pages/settings/coding-archived-page.tsx";
import { CodingGeneralPage } from "./pages/settings/coding-general-page.tsx";
import { CodingEditorSettingsPage } from "./pages/settings/coding-settings-page.tsx";
import { ContextBudgetSettingsPage } from "./pages/settings/context-budget-settings-page.tsx";
import { GeneralPage } from "./pages/settings/general-page.tsx";
import { McpSettingsPage } from "./pages/settings/mcp-settings-page.tsx";
import { MemoryPage } from "./pages/settings/memory-page.tsx";
import { RemoteSettingsPage } from "./pages/settings/remote-settings-page.tsx";
import { ScreenshotPage } from "./pages/settings/screenshot-page.tsx";
import { SettingsLayout } from "./pages/settings/settings-layout.tsx";
import { SkillsSettingsPage } from "./pages/settings/skills-settings-page.tsx";
import { UsageSettingsPage } from "./pages/settings/usage-settings-page.tsx";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** 打开设置前在哪个页面，关掉设置时回到那里。 */
    settingsReturnTo?: string;
    /** 从 Coding 工作台跳转至「上下文占用」设置页时携带的当前项目路径。 */
    contextProjectPath?: string;
  }
}

/**
 * Coding 工作台一直挂着：切到笔记时只是藏起来，切回来对话、草稿、终端都还在。
 * 设置是盖在上面的弹窗，关掉以后回到原来的功能。
 * 桌面端冷启动首次进首页时，在最上层盖一层轻量的启动动画，等本地项目与对话读完再平滑淡出。
 */
function RootLayout() {
  const module = useActiveModule();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [splashPhase, setSplashPhase] = useState<LaunchSplashPhase>(() =>
    shouldShowInitialLaunchSplash({ isDesktop, pathname }) ? "visible" : "done",
  );
  const [splashStage, setSplashStage] = useState<LaunchSplashStage>("connecting");
  const [dismissMode, setDismissMode] = useState<"normal" | "immediate" | null>(null);
  const [showSkipAction, setShowSkipAction] = useState(false);
  const splashStartedAtRef = useRef(Date.now());

  const requestSplashDismiss = useCallback((options?: { immediate?: boolean }) => {
    const mode = options?.immediate ? "immediate" : "normal";
    setDismissMode((current) => {
      if (current === "immediate") return current;
      if (current === "normal" && mode === "normal") return current;
      return mode;
    });
  }, []);

  // 启动期间如果通过快捷键或菜单跳去笔记、画布或设置，立刻撤掉启动动画让用户看到目标页面。
  useEffect(() => {
    if (splashPhase === "done") return;
    if (!shouldShowInitialLaunchSplash({ isDesktop, pathname })) {
      requestSplashDismiss({ immediate: true });
    }
  }, [pathname, requestSplashDismiss, splashPhase]);

  // 慢启动时给用户逃生入口，到兜底上限自动进入工作台，避免被卡死在动画页。
  useEffect(() => {
    if (splashPhase !== "visible" || dismissMode !== null) return;
    const skipTimer = setTimeout(
      () => setShowSkipAction(true),
      LAUNCH_SPLASH_TIMING.skipHintDelayMs,
    );
    const maxTimer = setTimeout(
      () => requestSplashDismiss({ immediate: true }),
      LAUNCH_SPLASH_TIMING.maxWaitMs,
    );
    return () => {
      clearTimeout(skipTimer);
      clearTimeout(maxTimer);
    };
  }, [dismissMode, requestSplashDismiss, splashPhase]);

  // 收到就绪或立即退场信号后，按需补齐极短的最小展示时长，避免闪屏。
  useEffect(() => {
    if (splashPhase !== "visible" || dismissMode === null) return;
    const waitMs = computeRemainingSplashMs({
      startedAtMs: splashStartedAtRef.current,
      nowMs: Date.now(),
      immediate: dismissMode === "immediate",
    });
    if (waitMs === 0) {
      setSplashPhase("exiting");
      return;
    }
    const timer = setTimeout(() => setSplashPhase("exiting"), waitMs);
    return () => clearTimeout(timer);
  }, [dismissMode, splashPhase]);

  // 淡出动画结束后彻底卸载启动层，不再占任何节点。
  useEffect(() => {
    if (splashPhase !== "exiting") return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const exitMs = reducedMotion ? 0 : LAUNCH_SPLASH_TIMING.exitDurationMs;
    const timer = setTimeout(() => setSplashPhase("done"), exitMs);
    return () => clearTimeout(timer);
  }, [splashPhase]);

  const isSettingsOpen = pathname.startsWith("/settings");

  return (
    <>
      <div
        hidden={isSettingsOpen}
        aria-hidden={splashPhase === "visible" || isSettingsOpen || undefined}
      >
        <AppShell>
          <div hidden={module !== "coding"} className="flex min-h-0 min-w-0 flex-1">
            <CodingPage
              onLaunchStageChange={setSplashStage}
              onInitialLoadReady={requestSplashDismiss}
            />
          </div>
          {module === "notes" && <NotesPage />}
          {module === "canvas" && <CanvasPage />}
        </AppShell>
      </div>
      <Outlet />
      {splashPhase !== "done" && (
        <LaunchSplash
          stage={splashStage}
          exiting={splashPhase === "exiting"}
          showSkipAction={showSkipAction}
          onSkip={() => requestSplashDismiss({ immediate: true })}
        />
      )}
    </>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => null,
});

/** 笔记。页面本身在 RootLayout 里按地址显示，这里只占个地址。 */
const notesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/notes",
  component: () => null,
});

/** 画布。页面本身在 RootLayout 里按地址显示，这里只占个地址。 */
const canvasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/canvas",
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

const aiSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/ai",
  component: AISettingsPage,
});

const screenshotSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/screenshot",
  component: ScreenshotPage,
});

const voiceRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/voice",
  beforeLoad: () => {
    throw redirect({ to: "/settings/ai" });
  },
});

const memoryRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/memory",
  component: MemoryPage,
});

const mcpSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/mcp",
  component: McpSettingsPage,
});

const skillsSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/skills",
  component: SkillsSettingsPage,
});

const contextBudgetSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/context",
  component: ContextBudgetSettingsPage,
});

const codingSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/coding",
  beforeLoad: () => {
    throw redirect({ to: "/settings/coding/general" });
  },
});

const codingGeneralSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/coding/general",
  component: CodingGeneralPage,
});

const codingEditorSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/coding/editor",
  component: CodingEditorSettingsPage,
});

const codingUsageSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/coding/usage",
  component: UsageSettingsPage,
});

const codingArchivedSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/coding/archived",
  component: CodingArchivedSettingsPage,
});

const remoteSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/remote",
  component: RemoteSettingsPage,
});

const aboutSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/about",
  component: AboutPage,
});

const notesAISettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/notes/ai",
  beforeLoad: () => {
    throw redirect({ to: "/settings/ai" });
  },
});

function RouteError({ error, reset }: ErrorComponentProps) {
  const { t } = useT();
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return (
    <main className="relative grid min-h-dvh place-items-center bg-background p-6 text-foreground">
      <div data-drag-region className="fixed inset-x-0 top-0 h-10 select-none" />
      <div className="flex w-full max-w-96 flex-col items-center gap-3 text-center">
        <CircleAlert aria-hidden="true" className="size-6 text-muted-foreground" />
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("router.error.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("router.error.description")}</p>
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
          {retrying ? t("common.retrying") : t("common.retry")}
        </Button>
        {detail && (
          <details className="w-full rounded-xl border border-border/75 bg-surface-elevated/60 text-left text-sm">
            <summary className="cursor-pointer px-3 py-2 text-xs text-muted-foreground">
              {t("router.error.details")}
            </summary>
            <pre
              data-selectable
              className="max-h-48 overflow-auto border-t border-border/60 px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap"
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
    notesRoute,
    canvasRoute,
    legacyCodingRoute,
    settingsRoute.addChildren([
      settingsIndexRoute,
      generalRoute,
      screenshotSettingsRoute,
      aiSettingsRoute,
      voiceRoute,
      memoryRoute,
      mcpSettingsRoute,
      skillsSettingsRoute,
      contextBudgetSettingsRoute,
      codingSettingsRoute,
      codingGeneralSettingsRoute,
      codingEditorSettingsRoute,
      codingUsageSettingsRoute,
      codingArchivedSettingsRoute,
      remoteSettingsRoute,
      aboutSettingsRoute,
      notesAISettingsRoute,
    ]),
  ]),
});

// 让 Link 的 to 参数有类型检查
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
