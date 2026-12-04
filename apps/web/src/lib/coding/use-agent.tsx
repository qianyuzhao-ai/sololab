import type { AgentApi, AgentConnectResult, AgentStatus } from "@sololab/desktop/api";
import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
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
        const currentStatus =
          state.status === "ready" ||
          state.status === "cliMissing" ||
          state.status === "authRequired"
            ? state.agentStatus
            : state.status === "closed" || state.status === "error"
              ? state.agentStatus
              : undefined;
        if (currentStatus) {
          publish({
            status: "authRequired",
            agentStatus: currentStatus,
            message: event.message,
          });
        } else {
          void desktop()
            .agent.status()
            .then((agentStatus) =>
              publish({ status: "authRequired", agentStatus, message: event.message }),
            )
            .catch(() => publish({ status: "error", message: event.message }));
        }
        return;
      }
      if (event.kind === "stateChanged") {
        if (event.state === "closed" && state.status === "ready") {
          publish({
            status: "closed",
            message: event.reason ?? "Agent 进程已退出。",
            agentStatus: state.agentStatus,
          });
        } else if (event.state === "ready" && state.status === "closed") {
          void connectAgent().catch(() => {});
        }
      }
    }
  });
}

/** 启动并连接当前选中的 ACP Agent；并发调用共用同一次握手。 */
export function connectAgent({ restart = false } = {}): Promise<AgentConnectResult> {
  if (!isDesktop) return Promise.reject(new Error("Coding 工作台只在 Mac App 里可用"));
  if (!restart && state.status === "ready") return Promise.resolve(state.connectResult);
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
  let initialStatus: AgentStatus | undefined;
  try {
    initialStatus = await api.status();
    if (!initialStatus.probe.installed) {
      publish({ status: "cliMissing", agentStatus: initialStatus });
      throw new Error(`未找到本机 ${initialStatus.activePreset.name} CLI`);
    }
    const connectResult = restart ? await api.restart() : await api.connect();
    const agentStatus = await api.status().catch(() => initialStatus as AgentStatus);
    publish({ status: "ready", api, connectResult, agentStatus });
    return connectResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (state.status === "cliMissing") throw error;
    if (isAgentAuthRequiredError(error)) {
      const agentStatus = initialStatus ?? (await api.status().catch(() => undefined));
      if (agentStatus) {
        publish({ status: "authRequired", agentStatus, message });
        throw error;
      }
    }
    publish({ status: "error", message, agentStatus: initialStatus });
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
