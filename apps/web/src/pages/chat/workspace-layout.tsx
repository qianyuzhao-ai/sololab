import { Outlet, useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { safeRedirect } from "../../lib/login-flow.ts";
import { AppShell } from "./app-shell.tsx";
import { ChatPage } from "./chat-page.tsx";

const CloseSettingsContext = createContext<(() => void) | null>(null);

export function useCloseSettings() {
  const close = useContext(CloseSettingsContext);
  if (!close) throw new Error("设置弹窗必须放在工作台里");
  return close;
}

/** 设置覆盖在对话上方，保留对话实例、草稿和任务定位。 */
export function WorkspaceLayout({ primaryAgentId }: { primaryAgentId: string }) {
  const location = useLocation();
  const params = useParams({ strict: false });
  const navigate = useNavigate();
  const inSettings = location.pathname.startsWith("/settings");
  const inChat = location.pathname === "/" || location.pathname.startsWith("/agents/");
  const background = useRef<{ agentId: string; taskId?: string; href: string }>({
    agentId: primaryAgentId,
    href: safeRedirect(location.state.settingsReturnTo),
  });
  const returnTo =
    inSettings && location.state.settingsReturnTo
      ? safeRedirect(location.state.settingsReturnTo)
      : background.current.href;
  const returnToCoding = /^\/coding\/?(?:[?#]|$)/.test(returnTo);
  const agentId = inSettings ? background.current.agentId : (params.agentId ?? primaryAgentId);
  const taskId = inSettings ? background.current.taskId : location.search.task;

  useLayoutEffect(() => {
    if (inChat) background.current = { agentId, taskId, href: location.href };
    else if (inSettings) background.current.href = returnTo;
  }, [inChat, inSettings, agentId, taskId, location.href, returnTo]);

  return (
    <CloseSettingsContext value={() => void navigate({ href: returnTo, replace: true })}>
      {(inChat || (inSettings && !returnToCoding)) && (
        <AppShell>
          <ChatPage key={agentId} agentId={agentId} taskId={taskId} />
        </AppShell>
      )}
      <Outlet />
    </CloseSettingsContext>
  );
}
