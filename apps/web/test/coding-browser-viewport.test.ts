import { describe, expect, it } from "vitest";
import { computeViewportPlacement, resolveViewportSpec } from "../src/lib/coding/browser-prefs.ts";

describe("内置浏览器视口解析与等比缩放布局", () => {
  it("在窄侧栏里选 1280×800 桌面视口时保持 1280×800 目标分辨率并等比缩放居中，不再硬裁成侧栏宽度", () => {
    const spec = resolveViewportSpec("1280x800");
    expect(spec).toEqual({ width: 1280, height: 800, mobile: false });

    const placement = computeViewportPlacement(
      { left: 800, top: 80, width: 500, height: 760 },
      spec,
    );
    expect(placement.emulated).toBe(true);
    expect(placement.targetWidth).toBe(1280);
    expect(placement.targetHeight).toBe(800);
    expect(placement.scale).toBeLessThan(0.5);
    expect(placement.bounds.width).toBe(Math.round(1280 * placement.scale));
    expect(placement.bounds.height).toBe(Math.round(800 * placement.scale));
    expect(placement.localLeft).toBeGreaterThanOrEqual(12);
    expect(placement.localTop).toBeGreaterThan(100);
  });

  it("支持手机/平板触屏标记、横竖屏旋转以及自定义宽高", () => {
    const phoneLandscape = resolveViewportSpec("phone", { rotated: true });
    expect(phoneLandscape).toEqual({ width: 844, height: 390, mobile: true });

    const custom = resolveViewportSpec("custom", { customSize: [320, 640] });
    expect(custom).toEqual({ width: 320, height: 640, mobile: true });

    const responsive = computeViewportPlacement(
      { left: 100, top: 50, width: 480, height: 700 },
      resolveViewportSpec("responsive"),
    );
    expect(responsive.emulated).toBe(false);
    expect(responsive.scale).toBe(1);
    expect(responsive.bounds).toEqual({ x: 100, y: 50, width: 480, height: 700 });
  });
});
