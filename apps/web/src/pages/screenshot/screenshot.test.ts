import { describe, expect, it } from "vitest";
import {
  computeLoupeDrawSpec,
  computeLoupePosition,
  computeToolbarPosition,
  constrainShapePoint,
  formatRgbHex,
  hitTestHandle,
  moveRect,
  normalizeRect,
  resizeRect,
} from "./geometry.ts";
import { fitTextInBox, sampleBlockColors, wrapMixedText } from "./translation-layout.ts";

describe("截屏几何与工具栏定位", () => {
  const bounds = { width: 1200, height: 800 };

  it("normalizes and clamps selection rects", () => {
    expect(normalizeRect(400, 300, 100, 50, bounds)).toEqual({
      x: 100,
      y: 50,
      width: 300,
      height: 250,
    });
    expect(normalizeRect(-20, -10, 1300, 900, bounds)).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 800,
    });
  });

  it("constrains shape points on shiftKey", () => {
    expect(constrainShapePoint(100, 100, 150, 120, "box", true)).toEqual({
      x: 150,
      y: 150,
    });
    const arrow45 = constrainShapePoint(0, 0, 100, 88, "arrow", true);
    expect(Math.round(arrow45.x)).toBe(Math.round(arrow45.y));
  });

  it("resizes, moves, and hit-tests selection handles", () => {
    const sel = { x: 200, y: 200, width: 300, height: 200 };
    expect(hitTestHandle({ x: 202, y: 199 }, sel)).toBe("nw");
    expect(hitTestHandle({ x: 500, y: 300 }, sel)).toBe("e");
    expect(hitTestHandle({ x: 350, y: 300 }, sel)).toBe("move");
    expect(hitTestHandle({ x: 50, y: 50 }, sel)).toBeNull();

    expect(resizeRect(sel, "nw", -50, 20, bounds)).toEqual({
      x: 150,
      y: 220,
      width: 350,
      height: 180,
    });
    expect(resizeRect(sel, "e", 200, 0, bounds)).toEqual({
      x: 200,
      y: 200,
      width: 500,
      height: 200,
    });
    expect(moveRect(sel, 900, 700, bounds)).toEqual({
      x: 900,
      y: 600,
      width: 300,
      height: 200,
    });
  });

  it("positions toolbar below selection, flips to top, and falls back inside on fullscreen", () => {
    const bar = { width: 460, height: 40 };

    // 底部空间充足 -> 选区下方
    expect(
      computeToolbarPosition({ x: 100, y: 100, width: 500, height: 200 }, bar, 0, bounds),
    ).toEqual({
      x: 140,
      y: 310,
      placement: "bottom",
    });

    // 贴近屏幕底部 -> 翻转至选区上方（含二级条高度）
    expect(
      computeToolbarPosition({ x: 100, y: 600, width: 500, height: 180 }, bar, 36, bounds),
    ).toEqual({
      x: 140,
      y: 506,
      placement: "top",
    });

    // 占满全屏 -> 缩进选区右下内侧
    expect(
      computeToolbarPosition({ x: 0, y: 0, width: 1200, height: 800 }, bar, 0, bounds),
    ).toEqual({
      x: 728,
      y: 748,
      placement: "inside",
    });
  });

  it("formats hex colors and computes loupe placement and pixel-aligned crop spec", () => {
    expect(formatRgbHex(0, 0, 0)).toBe("#000000");
    expect(formatRgbHex(255, 16, 171)).toBe("#FF10AB");
    expect(formatRgbHex(-10, 299, 12.6)).toBe("#00FF0D");

    expect(computeLoupePosition({ x: 100, y: 120 }, { width: 112, height: 152 }, bounds)).toEqual({
      x: 118,
      y: 138,
    });
    expect(computeLoupePosition({ x: 1150, y: 760 }, { width: 112, height: 152 }, bounds)).toEqual({
      x: 1020,
      y: 590,
    });
    // 极小视口时兜底夹紧在视口内
    expect(
      computeLoupePosition(
        { x: 10, y: 10 },
        { width: 112, height: 152 },
        { width: 120, height: 160 },
      ),
    ).toEqual({ x: 8, y: 8 });

    // 居中像素：11×11 源图铺满 110×110 画布
    expect(computeLoupeDrawSpec(50, 60, { width: 200, height: 200 }, 11, 110)).toEqual({
      centerPx: { x: 50, y: 60 },
      src: { x: 45, y: 55, width: 11, height: 11 },
      dst: { x: 0, y: 0, width: 110, height: 110 },
    });

    // 左上角 (0, 0)：只裁出右下方 6×6 像素并落到画布 (50, 50) 起，中心准星仍对准 (0, 0)
    expect(computeLoupeDrawSpec(0, 0, { width: 200, height: 200 }, 11, 110)).toEqual({
      centerPx: { x: 0, y: 0 },
      src: { x: 0, y: 0, width: 6, height: 6 },
      dst: { x: 50, y: 50, width: 60, height: 60 },
    });

    // 右下角 (199, 199)：只裁出左上方 6×6 像素并落到画布 (0, 0) 起，中心准星仍对准 (199, 199)
    expect(computeLoupeDrawSpec(250, 250, { width: 200, height: 200 }, 11, 110)).toEqual({
      centerPx: { x: 199, y: 199 },
      src: { x: 194, y: 194, width: 6, height: 6 },
      dst: { x: 0, y: 0, width: 60, height: 60 },
    });
  });
});

describe("原位翻译取色与自适应换行", () => {
  it("samples median border background color and preserves high-contrast foreground color", () => {
    const width = 40;
    const height = 30;
    const data = new Uint8ClampedArray(width * height * 4);
    // 整张画布填充浅灰背景 (240, 240, 240)
    for (let i = 0; i < width * height; i += 1) {
      data[i * 4] = 240;
      data[i * 4 + 1] = 240;
      data[i * 4 + 2] = 240;
      data[i * 4 + 3] = 255;
    }
    // 文字框 (10, 8, 20, 14) 内部画深蓝色文字像素 (20, 60, 180)
    for (let y = 11; y < 19; y += 1) {
      for (let x = 13; x < 26; x += 1) {
        const idx = (y * width + x) * 4;
        data[idx] = 20;
        data[idx + 1] = 60;
        data[idx + 2] = 180;
      }
    }

    const sampled = sampleBlockColors(
      { data, width, height },
      { x: 10, y: 8, width: 20, height: 14 },
    );
    expect(sampled.background).toBe("rgb(240, 240, 240)");
    expect(sampled.foreground).toBe("rgb(20, 60, 180)");
  });

  it("falls back to dark/light text when sampled foreground contrast is insufficient", () => {
    const width = 20;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      data[i * 4] = 20;
      data[i * 4 + 1] = 20;
      data[i * 4 + 2] = 25;
      data[i * 4 + 3] = 255;
    }
    // 内部几乎跟底色一样暗 -> 应回退到浅白字 #f9fafb
    const sampled = sampleBlockColors(
      { data, width, height },
      { x: 4, y: 4, width: 12, height: 12 },
    );
    expect(sampled.foreground).toBe("#f9fafb");
  });

  it("wraps mixed CJK/English text and shrinks font size to fit box", () => {
    const measureFixed = (text: string, fontSize = 14) => text.length * fontSize * 0.65;
    const wrapped = wrapMixedText("Hello 世界 SuperLongIdentifierToken", 90, (s) =>
      measureFixed(s, 14),
    );
    expect(wrapped.length).toBeGreaterThan(2);
    expect(wrapped.every((line) => measureFixed(line, 14) <= 90)).toBe(true);

    const fitted = fitTextInBox(
      "这是一段比较长的译文需要放进有限高度的文本框里",
      120,
      46,
      18,
      measureFixed,
    );
    expect(fitted.fontSize).toBeLessThan(18);
    expect(fitted.fontSize).toBeGreaterThanOrEqual(10);
  });
});
