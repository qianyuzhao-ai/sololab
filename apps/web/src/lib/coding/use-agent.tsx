import type { AgentApi, AgentConnectResult, AgentStatus } from "@sololab/desktop/api";
import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import { t } from "../i18n/index.ts";
import { desktop, isDesktop } from "../platform.ts";

export type AgentViewState =
  | { status: "unavailable" | "idle" | "connecting" }
  | { status: "cliMissing"; agentStatus: AgentStatus }
  | { status: "authRequired"; agentStatus: AgentStatus; message: string }
  | {
      status: "ready";
      api: AgentApi;
      connectResult: AgentConnectResult;
      agentStatus: AgentStatus;
    }
  | { status: "closed" | "error"; message: string; agentStatus?: AgentStatus };

/** 识别跨 Electron contextBridge 还原的 ACP 未登录错误（code === -32000）。 */
export function isAgentAuthRequiredError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === "AgentAuthRequiredError" || candidate.code === -32000;
}

let state: AgentViewState = { status: isDesktop ? "idle" : "unavailable" };
let connecting: Promise<AgentConnectResult> | undefined;
let watching = false;
const listeners = new Set<() => void>();

function publish(next: AgentViewState) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot() {
  return state;
}

function ensureEventWatch() {
  if (!isDesktop || watching) return;
  watching = true;
  desktop().agent.onEvents((events) => {
    for (const event of events) {
      if (event.kind === "authRequired") {
        // 多 Agent 模式下，只把当前单 Agent 或全部已启用 Agent 均不可用时才切到全页登录引导；
        // 其他情况刷新状态让用户可见，不影响其他可用 Agent。
        void desktop()
          .agent.status()
          .then((agentStatus) => {
            const anyReady = agentStatus.agents.some(
              (item) => item.state === "ready" && item.presetId !== event.presetId,
            );
            if (anyReady && state.status === "ready") {
              publish({ ...state, agentStatus });
              return;
            }
            publish({ status: "authRequired", agentStatus, message: event.message });
          })
          .catch(() => publish({ status: "error", message: event.message }));
        return;
      }
      if (event.kind === "stateChanged") {
        if (event.state === "closed" && state.status === "ready") {
          const prevReady = state;
          void desktop()
            .agent.status()
            .then((agentStatus) => {
              const anyReady = agentStatus.agents.some((item) => item.state === "ready");
              if (anyReady) {
                if (state.status === "ready") publish({ ...state, agentStatus });
              } else {
                publish({
                  status: "closed",
                  message: event.reason ?? t("coding.agent.processExited"),
                  agentStatus,
                });
              }
            })
            .catch(() => {
              publish({
                status: "closed",
                message: event.reason ?? t("coding.agent.processExited"),
                agentStatus: prevReady.agentStatus,
              });
            });
        } else if (event.state === "ready" && state.status === "closed") {
          void connectAgent().catch(() => {});
        } else if (event.state === "ready" && state.status === "ready") {
          void refreshAgentStatus().catch(() => {});
        }
      }
    }
  });
}

/** 启动并连接已启用的 ACP Agent；并发调用共用同一次握手。 */
export function connectAgent({
  restart = false,
  forceReconnect = false,
} = {}): Promise<AgentConnectResult> {
  if (!isDesktop) return Promise.reject(new Error(t("coding.agent.macOnly")));
  if (!restart && !forceReconnect && state.status === "ready") {
    return Promise.resolve(state.connectResult);
  }
  connecting ??= Promise.resolve()
    .then(() => start(restart))
    .finally(() => {
      connecting = undefined;
    });
  return connecting;
}

/** 主动重启当前 ACP Agent 并重新连接（例如刚完成本机登录后）。 */
export function restartAgent(): Promise<AgentConnectResult> {
  return connectAgent({ restart: true });
}

/** 刷新一次 agentStatus（比如设置页切换预设或 Notes MCP 状态变化时）。 */
export async function refreshAgentStatus(): Promise<AgentStatus | undefined> {
  if (!isDesktop) return undefined;
  const agentStatus = await desktop().agent.status();
  if (state.status === "ready") {
    publish({ ...state, agentStatus });
  }
  return agentStatus;
}

/** 由业务请求捕获到 authRequired 错误时主动切到登录引导页。 */
export function markAgentAuthRequired(message: string) {
  if (state.status === "ready") {
    publish({ status: "authRequired", agentStatus: state.agentStatus, message });
    return;
  }
  if (!isDesktop) return;
  void desktop()
    .agent.status()
    .then((agentStatus) => publish({ status: "authRequired", agentStatus, message }))
    .catch(() => publish({ status: "error", message }));
}

async function start(restart: boolean): Promise<AgentConnectResult> {
  ensureEventWatch();
  publish({ status: "connecting" });
  const api = desktop().agent;
  try {
    const connectResult = restart ? await api.restart() : await api.connect();
    const agentStatus = await api.status();
    publish({ status: "ready", api, connectResult, agentStatus });
    return connectResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const agentStatus = await api.status().catch(() => undefined);
    if (agentStatus && !agentStatus.probe.installed) {
      publish({ status: "cliMissing", agentStatus });
      throw error;
    }
    if (isAgentAuthRequiredError(error) && agentStatus) {
      publish({ status: "authRequired", agentStatus, message });
      throw error;
    }
    publish({ status: "error", message, agentStatus });
    throw error;
  }
}

const AgentContext = createContext<AgentViewState | null>(null);

export function AgentProvider({ children }: { children: ReactNode }) {
  const value = useSyncExternalStore(subscribe, snapshot);
  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}

export function useAgent() {
  const value = useContext(AgentContext);
  if (!value) throw new Error("useAgent 必须在 AgentProvider 内调用");
  return {
    state: value,
    connect: connectAgent,
    restart: restartAgent,
    refreshStatus: refreshAgentStatus,
    markAuthRequired: markAgentAuthRequired,
  };
}
