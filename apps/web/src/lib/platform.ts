/** 网页跑在哪：浏览器里（只在本地开发时用），还是 Mac App（Tauri）里。Tauri 会在页面上挂 `__TAURI_INTERNALS__`。 */
export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
