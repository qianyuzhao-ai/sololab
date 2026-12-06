import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppToaster } from "./components/app-toaster.tsx";
import { router } from "./router.tsx";
import "./styles.css";
import "./lib/preferences.ts";
import { sessionFocusRequests } from "./lib/coding/panel-requests.ts";
import { AgentProvider } from "./lib/coding/use-agent.tsx";
import { desktop, isDesktop } from "./lib/platform.ts";
import { initAutoHideScrollbars } from "./lib/scrollbar.ts";
import { ScreenshotOverlayPage } from "./pages/screenshot/screenshot-overlay-page.tsx";
import { TrayUsagePage } from "./pages/tray/tray-usage-page.tsx";

if (isDesktop && navigator.platform.startsWith("Mac")) {
  document.documentElement.dataset.platform = "macos";
}
initAutoHideScrollbars();

/** 接口数据的缓存。窗口重新获得焦点时不自动重拉，免得编辑到一半列表跳动。 */
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

const root = document.getElementById("root");
if (!root) throw new Error("找不到 #root 节点");

const isTrayUsage = window.location.pathname === "/tray/usage";
const isScreenshotOverlay = window.location.pathname === "/screenshot";

if (isTrayUsage) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
} else if (isScreenshotOverlay) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  document.body.style.overflow = "hidden";
} else if (isDesktop) {
  desktop().app.onNavigate((path) => {
    if (path.startsWith("/") && !path.startsWith("//")) {
      void router.navigate({ href: path });
    }
  });
  desktop().notifications.onClick((event) => {
    if (!event.sessionId) return;
    void router.navigate({ to: "/" });
    sessionFocusRequests.send({ sessionId: event.sessionId });
  });
}

createRoot(root).render(
  <StrictMode>
    {isTrayUsage ? (
      <TrayUsagePage />
    ) : isScreenshotOverlay ? (
      <ScreenshotOverlayPage />
    ) : (
      <QueryClientProvider client={queryClient}>
        <AgentProvider>
          <RouterProvider router={router} />
          <AppToaster />
        </AgentProvider>
      </QueryClientProvider>
    )}
  </StrictMode>,
);
