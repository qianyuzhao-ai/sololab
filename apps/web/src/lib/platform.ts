import type { DesktopApi } from "@sololab/desktop/api";

declare global {
  interface Window {
    /** Electron 的预加载脚本挂的本机能力接口（apps/desktop/src/preload）。 */
    sololab?: DesktopApi;
  }
}

/**
 * 网页跑在哪：浏览器里（只在本地开发时用），还是 Mac App 里。
 *
 * Mac App 正在从 Tauri 迁到 Electron（docs/v1.md 第 2～4 块），这段时间两种壳都要认：
 * Tauri 会在页面上挂 `__TAURI_INTERNALS__`，Electron 的预加载脚本挂 `window.sololab`。
 */
export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const isElectron = typeof window !== "undefined" && window.sololab !== undefined;
export const isDesktop = isTauri || isElectron;

/** Electron 的本机能力接口。不在 Electron 里就报错。 */
export function electron(): DesktopApi {
  const api = typeof window === "undefined" ? undefined : window.sololab;
  if (!api) throw new Error("不在 Electron 里");
  return api;
}
