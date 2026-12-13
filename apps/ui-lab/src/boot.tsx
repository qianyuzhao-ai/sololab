import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppToaster } from "@/components/app-toaster.tsx";
import { AgentProvider } from "@/lib/coding/use-agent.tsx";
import "@/lib/preferences.ts";
import { initAutoHideScrollbars } from "@/lib/scrollbar.ts";
import { router } from "@/router.tsx";
import "./styles.css";
import { UiLabHud } from "./ui-lab-hud.tsx";

if (navigator.platform.startsWith("Mac")) {
  document.documentElement.dataset.platform = "macos";
}
initAutoHideScrollbars();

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
        <AppToaster />
        <UiLabHud />
      </AgentProvider>
    </QueryClientProvider>
  </StrictMode>,
);
