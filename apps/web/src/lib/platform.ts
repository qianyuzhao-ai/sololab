/**
 * 网页跑在哪：浏览器里，还是 Mac App（Tauri）里。
 *
 * - 浏览器：跟服务端同源，相对路径，登录靠 HttpOnly cookie。这里的函数基本都是原样返回。
 * - Mac App：页面地址是 tauri://localhost，跟服务端不同源。
 *   接口发到 VITE_API_BASE（打包时写死），登录用 Bearer，token 存在 macOS 钥匙串里；
 *   WebSocket 带不了请求头，每次连之前先换一张 60 秒的票据放在地址上。
 */
import { type ClientApp, SocketTicketResponse } from "@sololab/protocol";

/** 服务端地址，末尾不带斜杠。网页版是空的（同源）。 */
export const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");

/** 在不在 Mac App 里。Tauri 会在页面上挂这个对象。 */
export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** 握手时告诉服务端自己是哪个客户端。 */
export const clientApp: ClientApp = isDesktop ? "macos" : "web";

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

// ---- 会话 token（只有 Mac App 用）----

/**
 * 钥匙串只读一次，之后都用内存里的。存的是 Promise 而不是结果：
 * 启动时好几个请求同时要 token，如果各读各的，系统会连弹好几个「允许访问钥匙串」的框。
 */
let tokenPromise: Promise<string | null> | undefined;

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

let invoke: Invoke = tauriInvoke;
let desktop = isDesktop;

/** 测试用：换掉 Tauri 命令，假装在 App 里。 */
export function __setDesktopForTest(fake: Invoke | null): void {
  invoke = fake ?? tauriInvoke;
  desktop = fake !== null || isDesktop;
  tokenPromise = undefined;
}

/** 读会话 token。网页版永远是 null（用 cookie）。读钥匙串失败（比如用户拒绝了）也当没登录。 */
export function getToken(): Promise<string | null> {
  if (!desktop) return Promise.resolve(null);
  tokenPromise ??= invoke<string | null>("auth_token_get").then(
    (token) => token ?? null,
    (e: unknown) => {
      console.error("读钥匙串失败", e);
      return null;
    },
  );
  return tokenPromise;
}

export async function setToken(token: string | null): Promise<void> {
  if (!desktop) return;
  tokenPromise = Promise.resolve(token);
  await invoke(token ? "auth_token_set" : "auth_token_clear", token ? { token } : undefined);
}

/** 要加在请求上的登录头。网页版是空的。 */
export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}

// ---- WebSocket 地址 ----

function socketBase(): string {
  if (API_BASE) return API_BASE.replace(/^http/, "ws");
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}`;
}

/**
 * WebSocket 地址。网页版直接给字符串（cookie 会自动带上）；
 * Mac App 给一个函数，每次连接（包括重连）前现换一张票据。
 */
export function socketUrl(path: string): string | (() => Promise<string>) {
  const url = `${socketBase()}${path}`;
  if (!isDesktop) return url;
  return async () => {
    const res = await fetch(apiUrl("/api/ws-ticket"), {
      method: "POST",
      headers: await authHeaders(),
    });
    if (!res.ok) throw new Error(`换票据失败（${res.status}）`);
    const { ticket } = SocketTicketResponse.parse(await res.json());
    return `${url}?ticket=${encodeURIComponent(ticket)}`;
  };
}
