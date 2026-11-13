import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { router } from "./router.tsx";
import "./styles.css";
import "./lib/preferences.ts";
import { CodexProvider } from "./lib/coding/use-codex.tsx";
import { isDesktop, isElectron } from "./lib/platform.ts";

if (isDesktop && navigator.platform.startsWith("Mac")) {
  document.documentElement.dataset.platform = "macos";
}
// 迁移期两种壳并存，样式里按这个区分（比如窗口拖动）。
if (isElectron) document.documentElement.dataset.shell = "electron";

/** 接口数据的缓存。窗口重新获得焦点时不自动重拉，免得编辑到一半列表跳动。 */
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

const root = document.getElementById("root");
if (!root) throw new Error("找不到 #root 节点");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <CodexProvider>
        <RouterProvider router={router} />
      </CodexProvider>
    </QueryClientProvider>
  </StrictMode>,
);
