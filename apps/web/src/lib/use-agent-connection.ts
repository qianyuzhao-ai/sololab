import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AgentConnection, type ConnectionSnapshot } from "./agent-connection.ts";

/** 根据当前页面地址拼出 agent 的 WebSocket 地址。开发时经 Vite 代理转到 wrangler。 */
export function agentSocketUrl(agentId: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/agents/${encodeURIComponent(agentId)}/ws`;
}

/** 连上某个 agent，组件卸载或换 agent 时自动断开。 */
export function useAgentConnection(agentId: string): ConnectionSnapshot {
  const connection = useMemo(
    () =>
      new AgentConnection({
        url: agentSocketUrl(agentId),
        app: "web",
        appVersion: __APP_VERSION__,
      }),
    [agentId],
  );

  // 开发模式下 StrictMode 会让这里执行"启动 → 停止 → 启动"，start/stop 可以重复调用，没问题。
  useEffect(() => {
    connection.start();
    return () => connection.stop();
  }, [connection]);

  return useSyncExternalStore(connection.subscribe, connection.getSnapshot);
}
