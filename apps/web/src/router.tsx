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
import { AppShell, useActiveModule } from "./pages/app-shell.tsx";
import { CanvasPage } from "./pages/canvas/canvas-page.tsx";
import { CodingPage } from "./pages/coding/coding-page.tsx";
import { NotesPage } from "./pages/notes/notes-page.tsx";
import { AISettingsPage } from "./pages/settings/ai-settings-page.tsx";
import { CodingArchivedSettingsPage } from "./pages/settings/coding-archived-page.tsx";
import { CodingEditorSettingsPage } from "./pages/settings/coding-settings-page.tsx";
import { GeneralPage } from "./pages/settings/general-page.tsx";
import { MemoryPage } from "./pages/settings/memory-page.tsx";
import { ScreenshotPage } from "./pages/settings/screenshot-page.tsx";
import { SettingsLayout } from "./pages/settings/settings-layout.tsx";
import { UsageSettingsPage } from "./pages/settings/usage-settings-page.tsx";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** 打开设置前在哪个页面，关掉设置时回到那里。 */
    settingsReturnTo?: string;
  }
}

/**
 * Coding 工作台一直挂着：切到笔记时只是藏起来，切回来对话、草稿、终端都还在。
 * 设置是盖在上面的弹窗，关掉以后回到原来的功能。
 */
function RootLayout() {
  const module = useActiveModule();
  return (
    <>
      <AppShell>
        <div hidden={module !== "coding"} className="flex min-h-0 min-w-0 flex-1">
          <CodingPage />
        </div>
        {module === "notes" && <NotesPage />}
        {module === "canvas" && <CanvasPage />}
      </AppShell>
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

const notesAISettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/notes/ai",
  beforeLoad: () => {
    throw redirect({ to: "/settings/ai" });
  },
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
      codingSettingsRoute,
      codingEditorSettingsRoute,
      codingUsageSettingsRoute,
      codingArchivedSettingsRoute,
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
