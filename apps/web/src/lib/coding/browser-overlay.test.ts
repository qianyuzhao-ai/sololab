import { describe, expect, it } from "vitest";
import {
  BROWSER_OVERLAY_SELECTOR,
  isRectBlockedByOverlays,
  type OverlayElementLike,
  type RectBounds,
  rectsIntersect,
} from "./browser-overlay.ts";

function makeOverlay(bounds: Partial<RectBounds> & { hidden?: boolean }): OverlayElementLike {
  const left = bounds.left ?? 0;
  const top = bounds.top ?? 0;
  const width = bounds.width ?? (bounds.right !== undefined ? bounds.right - left : 0);
  const height = bounds.height ?? (bounds.bottom !== undefined ? bounds.bottom - top : 0);
  return {
    hidden: bounds.hidden,
    getBoundingClientRect: () => ({
      left,
      top,
      right: bounds.right ?? left + width,
      bottom: bounds.bottom ?? top + height,
      width,
      height,
    }),
  };
}

describe("内置浏览器浮层遮挡判断", () => {
  const browserRect = { x: 800, y: 100, width: 480, height: 700 };

  it("矩形不重叠或仅贴边时不算遮挡", () => {
    expect(
      rectsIntersect(browserRect, {
        left: 200,
        top: 500,
        right: 780,
        bottom: 760,
        width: 580,
        height: 260,
      }),
    ).toBe(false);
    // 刚好贴着浏览器左边界（right === 800）也不算盖住
    expect(
      rectsIntersect(browserRect, {
        left: 200,
        top: 500,
        right: 800,
        bottom: 760,
        width: 600,
        height: 260,
      }),
    ).toBe(false);
  });

  it("左侧输入框打开 @ 或 / 菜单（不与右侧浏览器重叠）时不会藏起浏览器", () => {
    const slashOrMentionListbox = makeOverlay({
      left: 260,
      top: 420,
      width: 500,
      height: 280,
    });
    const root = {
      querySelectorAll: (selector: string) => {
        expect(selector).toBe(BROWSER_OVERLAY_SELECTOR);
        return [slashOrMentionListbox];
      },
    };
    expect(isRectBlockedByOverlays(browserRect, root)).toBe(false);
  });

  it("右侧栏菜单或报错弹层盖到浏览器区域时会藏起浏览器", () => {
    const rightDropdown = makeOverlay({
      left: 1020,
      top: 84,
      width: 240,
      height: 220,
    });
    const root = {
      querySelectorAll: () => [rightDropdown],
    };
    expect(isRectBlockedByOverlays(browserRect, root)).toBe(true);
  });

  it("全屏弹窗遮罩层会藏起浏览器，隐藏或零尺寸元素不会误判", () => {
    const hiddenOverlay = makeOverlay({
      left: 0,
      top: 0,
      width: 1440,
      height: 900,
      hidden: true,
    });
    const emptyOverlay = makeOverlay({ left: 820, top: 120, width: 0, height: 0 });
    expect(
      isRectBlockedByOverlays(browserRect, {
        querySelectorAll: () => [hiddenOverlay, emptyOverlay],
      }),
    ).toBe(false);

    const dialogBackdrop = makeOverlay({ left: 0, top: 0, width: 1440, height: 900 });
    expect(
      isRectBlockedByOverlays(browserRect, {
        querySelectorAll: () => [dialogBackdrop],
      }),
    ).toBe(true);
  });
});
