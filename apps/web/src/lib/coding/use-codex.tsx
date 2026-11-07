import { CodexClient } from "@sololab/codex-protocol";
import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import { isDesktop } from "../platform.ts";
import { TauriCodexTransport } from "./tauri-transport.ts";

type CodexState =
  | { status: "unavailable" | "idle" | "connecting" }
  | { status: "ready"; client: CodexClient }
  | { status: "closed" | "error"; message: string };

let state: CodexState = { status: isDesktop ? "idle" : "unavailable" };
let connecting: Promise<CodexClient> | undefined;
let previous: TauriCodexTransport | undefined;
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

/** 第一次打开 Coding 时调用；并发调用共用同一次握手。 */
export function connectCodex({ reloadLocalAuth = false } = {}): Promise<CodexClient> {
  if (!isDesktop) return Promise.reject(new Error("Coding 工作台只在 Mac App 里可用"));
  if (!reloadLocalAuth && state.status === "ready" && !state.client.closed)
    return Promise.resolve(state.client);
  connecting ??= Promise.resolve()
    .then(start)
    .finally(() => {
      connecting = undefined;
    });
  return connecting;
}

async function start(): Promise<CodexClient> {
  publish({ status: "connecting" });
  try {
    await previous?.stop();
    let client: CodexClient;
    try {
      client = await initializeClient();
    } catch (error) {
      if (!(error instanceof Error) || error.message.trim() !== "Already initialized") throw error;
      // 热更新后，前端可能丢失连接引用，而原来的 app-server 仍在运行。
      client = await initializeClient();
    }
    publish({ status: "ready", client });
    return client;
  } catch (error) {
    publish({ status: "error", message: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

async function initializeClient(): Promise<CodexClient> {
  const transport = await TauriCodexTransport.start();
  previous = transport;
  const client = new CodexClient(transport);
  transport.onClose((message) => {
    if (state.status === "ready" && state.client === client) {
      publish({ status: "closed", message });
    }
  });
  try {
    await client.initialize({ name: "sololab", title: "SoloLab", version: "0.0.0" });
    if (client.closed) throw new Error("Codex 在握手期间退出");
  } catch (error) {
    client.close();
    await transport.stop();
    throw error;
  }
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
  return { state, connect: connectCodex };
}
