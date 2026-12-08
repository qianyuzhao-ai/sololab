import type { BrowserRect } from "@sololab/desktop/api";

/**
 * 原生 WebContentsView 叠在页面最顶层，会盖住浮在它上面的 DOM 菜单和弹窗。
 * 这里列出可能盖住浏览器的浮层元素（含全屏模态遮罩），后续按实际矩形是否重叠来决定要不要临时藏起浏览器。
 */
export const BROWSER_OVERLAY_SELECTOR = [
  '[role="menu"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="listbox"]',
  '[data-slot="popover-content"]',
  '[data-slot="dialog-overlay"]',
  '[data-slot="alert-dialog-overlay"]',
  '[data-slot="sheet-overlay"]',
].join(", ");

export type RectBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

export type OverlayElementLike = {
  getBoundingClientRect(): RectBounds;
  hidden?: boolean;
};

export type OverlayQueryRoot = {
  querySelectorAll(selector: string): Iterable<OverlayElementLike>;
};

/** 判断两个屏幕矩形是否存在重叠区域（仅贴边不算重叠）。 */
export function rectsIntersect(a: BrowserRect, b: RectBounds): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  return a.x < b.right && a.x + a.width > b.left && a.y < b.bottom && a.y + a.height > b.top;
}

function isOverlayVisible(element: OverlayElementLike): boolean {
  if (element.hidden) return false;
  if (typeof window === "undefined" || typeof Element === "undefined") return true;
  if (!(element instanceof Element)) return true;
  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

/**
 * 判断浏览器视图的目标矩形是否真的被页面上的可见浮层盖住。
 * 这样左侧输入框打开 `@` / `/` 菜单或左侧下拉菜单时，只要没碰到右侧浏览器区域，就不会把浏览器藏白。
 */
export function isRectBlockedByOverlays(
  target: BrowserRect,
  root: OverlayQueryRoot = document,
): boolean {
  if (target.width <= 0 || target.height <= 0) return false;
  for (const overlay of root.querySelectorAll(BROWSER_OVERLAY_SELECTOR)) {
    const rect = overlay.getBoundingClientRect();
    if (!rectsIntersect(target, rect)) continue;
    if (isOverlayVisible(overlay)) return true;
  }
  return false;
}
