import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { router } from "./router.tsx";
import "./styles.css";
import "./lib/preferences.ts";
import { AgentProvider } from "./lib/coding/use-agent.tsx";
import { isDesktop } from "./lib/platform.ts";

if (isDesktop && navigator.platform.startsWith("Mac")) {
  document.documentElement.dataset.platform = "macos";
}

/** 接口数据的缓存。窗口重新获得焦点时不自动重拉，免得编辑到一半列表跳动。 */
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

const root = document.getElementById("root");
if (!root) throw new Error("找不到 #root 节点");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AgentProvider>
        <RouterProvider router={router} />
      </AgentProvider>
    </QueryClientProvider>
  </StrictMode>,
);
