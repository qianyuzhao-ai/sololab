import { type CodexConnection, RemoteCodexClient } from "@sololab/codex-protocol";
import type {
  CodexRuntimeProgress as RuntimeProgress,
  CodexRuntimeStatus as RuntimeStatus,
} from "@sololab/desktop/api";
import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import { codexRuntimeStatus, installCodexRuntime as installRuntime } from "../desktop.ts";
import { desktop, isDesktop } from "../platform.ts";

type CodexState =
  | { status: "unavailable" | "idle" | "connecting" }
  | { status: "ready"; client: CodexConnection }
  | { status: "needsRuntime"; runtime: RuntimeStatus; error?: string }
  | { status: "installing"; runtime: RuntimeStatus; progress: RuntimeProgress }
  | { status: "closed" | "error"; message: string };

let state: CodexState = { status: isDesktop ? "idle" : "unavailable" };
let connecting: Promise<CodexConnection> | undefined;
const listeners = new Set<() => void>();

function publish(next: CodexState) {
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

/** 第一次打开 Coding 时调用；并发调用共用同一次握手。reloadLocalAuth：重启 app-server，让它重新读登录状态。 */
export function connectCodex({ reloadLocalAuth = false } = {}): Promise<CodexConnection> {
  if (!isDesktop) return Promise.reject(new Error("Coding 工作台只在 Mac App 里可用"));
  if (!reloadLocalAuth && state.status === "ready" && !state.client.closed)
    return Promise.resolve(state.client);
  connecting ??= Promise.resolve()
    .then(() => start(reloadLocalAuth))
    .finally(() => {
      connecting = undefined;
    });
  return connecting;
}

export async function installCodexRuntime() {
  if (state.status !== "needsRuntime") return;
  const { runtime } = state;
  publish({ status: "installing", runtime, progress: { stage: "downloading", bytes: 0 } });
  try {
    await installRuntime((value) => {
      if (state.status === "installing")
        publish({ status: "installing", runtime, progress: value });
    });
  } catch (error) {
    publish({
      status: "needsRuntime",
      runtime,
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  await connectCodex();
}

async function start(reloadLocalAuth: boolean): Promise<CodexConnection> {
  publish({ status: "connecting" });
  try {
    const runtime = await codexRuntimeStatus();
    if (!runtime.installed) {
      publish({ status: "needsRuntime", runtime });
      throw new Error("Codex 运行时尚未安装");
    }
    const client = await connectCenter(reloadLocalAuth);
    publish({ status: "ready", client });
    return client;
  } catch (error) {
    if (state.status !== "needsRuntime") {
      publish({ status: "error", message: error instanceof Error ? error.message : String(error) });
    }
    throw error;
  }
}

/** 当前连接断了就把状态改成 closed，界面会提示。 */
function watchClose(
  client: CodexConnection,
  onClose: (listener: (reason: string) => void) => void,
) {
  onClose((message) => {
    if (state.status === "ready" && state.client === client) publish({ status: "closed", message });
  });
}

// 真正的 CodexClient 在主进程的 Codex 中心里，这里拿的是替身（RemoteCodexClient）。

let watchingCenter = false;

async function connectCenter(reloadLocalAuth: boolean): Promise<CodexConnection> {
  const port = desktop().codex;
  if (!watchingCenter) {
    watchingCenter = true;
    // 中心在 app-server 崩溃后会自己重启，好了发 ready。这时界面也自动重连。
    port.onEvents((events) => {
      if (events.some((event) => event.kind === "ready") && state.status === "closed") {
        void connectCodex().catch(() => {});
      }
    });
  }
  if (reloadLocalAuth) await port.restart();
  if (state.status === "ready") state.client.close();
  const client = await RemoteCodexClient.connect(port);
  watchClose(client, (listener) => client.onClose(listener));
  return client;
}

const CodexContext = createContext<CodexState | null>(null);

export function CodexProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(subscribe, snapshot);
  return <CodexContext.Provider value={state}>{children}</CodexContext.Provider>;
}

export function useCodex() {
  const state = useContext(CodexContext);
  if (!state) throw new Error("useCodex 必须在 CodexProvider 内调用");
  return { state, connect: connectCodex, install: installCodexRuntime };
}
