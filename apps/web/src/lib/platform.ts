import type { DesktopApi } from "@sololab/desktop/api";

declare global {
  interface Window {
    /** Electron 的预加载脚本挂的本机能力接口（apps/desktop/src/preload）。 */
    sololab?: DesktopApi;
  }
}

/** 网页跑在哪：Mac App（Electron）里，还是浏览器里（只在本地开发时用）。 */
export const isDesktop = typeof window !== "undefined" && window.sololab !== undefined;

/** Mac App 的本机能力接口。不在 Mac App 里就报错。 */
export function desktop(): DesktopApi {
  const api = typeof window === "undefined" ? undefined : window.sololab;
  if (!api) throw new Error("不在 Mac App 里");
  return api;
}
