import type { Point, Rect, ResizeHandle, Size } from "./types.ts";

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

/** 规范化任意两点形成的矩形，并限制在屏幕范围内。 */
export function normalizeRect(x1: number, y1: number, x2: number, y2: number, bounds: Size): Rect {
  const cx1 = clamp(x1, 0, bounds.width);
  const cy1 = clamp(y1, 0, bounds.height);
  const cx2 = clamp(x2, 0, bounds.width);
  const cy2 = clamp(y2, 0, bounds.height);
  const x = Math.min(cx1, cx2);
  const y = Math.min(cy1, cy2);
  return {
    x,
    y,
    width: Math.abs(cx2 - cx1),
    height: Math.abs(cy2 - cy1),
  };
}

/** 按住 Shift 时约束形状为正方/正圆或 45° 步进方向。 */
export function constrainShapePoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  mode: "box" | "arrow",
  shiftKey: boolean,
): Point {
  if (!shiftKey) return { x: x2, y: y2 };
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (mode === "box") {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return {
      x: x1 + (dx >= 0 ? side : -side),
      y: y1 + (dy >= 0 ? side : -side),
    };
  }
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return { x: x2, y: y2 };
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: x1 + Math.cos(angle) * dist,
    y: y1 + Math.sin(angle) * dist,
  };
}

/** 拖拽 8 个缩放手柄微调选区边界，保证最小尺寸与屏幕边界不溢出。 */
export function resizeRect(
  rect: Rect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  bounds: Size,
  minSize = 12,
): Rect {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;

  const safeMinW = Math.min(minSize, bounds.width);
  const safeMinH = Math.min(minSize, bounds.height);

  if (handle.includes("w")) {
    left = clamp(rect.x + dx, 0, right - safeMinW);
  }
  if (handle.includes("e")) {
    right = clamp(rect.x + rect.width + dx, left + safeMinW, bounds.width);
  }
  if (handle.includes("n")) {
    top = clamp(rect.y + dy, 0, bottom - safeMinH);
  }
  if (handle.includes("s")) {
    bottom = clamp(rect.y + rect.height + dy, top + safeMinH, bounds.height);
  }

  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/** 平移选区并夹紧到屏幕范围内。 */
export function moveRect(rect: Rect, dx: number, dy: number, bounds: Size): Rect {
  const maxX = Math.max(0, bounds.width - rect.width);
  const maxY = Math.max(0, bounds.height - rect.height);
  return {
    x: clamp(rect.x + dx, 0, maxX),
    y: clamp(rect.y + dy, 0, maxY),
    width: rect.width,
    height: rect.height,
  };
}

/** 命中测试：优先检测 8 个缩放手柄，其次检测是否在选区内部拖动。 */
export function hitTestHandle(
  point: Point,
  selection: Rect,
  hitRadius = 8,
): ResizeHandle | "move" | null {
  const left = selection.x;
  const top = selection.y;
  const right = selection.x + selection.width;
  const bottom = selection.y + selection.height;
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;

  const handles: Array<[ResizeHandle, number, number]> = [
    ["nw", left, top],
    ["ne", right, top],
    ["se", right, bottom],
    ["sw", left, bottom],
    ["n", midX, top],
    ["e", right, midY],
    ["s", midX, bottom],
    ["w", left, midY],
  ];

  for (const [name, hx, hy] of handles) {
    if (Math.abs(point.x - hx) <= hitRadius && Math.abs(point.y - hy) <= hitRadius) {
      return name;
    }
  }

  if (point.x >= left && point.x <= right && point.y >= top && point.y <= bottom) {
    return "move";
  }
  return null;
}

/**
 * 计算悬浮工具栏（含上下文二级条）在屏幕中的最佳位置：
 * 优先选区右下外侧 -> 下方放不下时翻转至选区上方 -> 上下都不够时缩进选区右下内侧。
 */
export function computeToolbarPosition(
  selection: Rect,
  toolbarSize: Size,
  subbarHeight: number,
  viewport: Size,
): { x: number; y: number; placement: "bottom" | "top" | "inside" } {
  const gap = 10;
  const edge = 8;
  const totalHeight = toolbarSize.height + (subbarHeight > 0 ? subbarHeight + 8 : 0);

  const clampedOuterX = clamp(
    selection.x + selection.width - toolbarSize.width,
    edge,
    Math.max(edge, viewport.width - toolbarSize.width - edge),
  );

  const bottomY = selection.y + selection.height + gap;
  if (bottomY + totalHeight <= viewport.height - edge) {
    return { x: clampedOuterX, y: bottomY, placement: "bottom" };
  }

  const topY = selection.y - totalHeight - gap;
  if (topY >= edge) {
    return { x: clampedOuterX, y: topY, placement: "top" };
  }

  const insideX = clamp(
    selection.x + selection.width - toolbarSize.width - 12,
    edge,
    Math.max(edge, viewport.width - toolbarSize.width - edge),
  );
  const insideY = clamp(
    selection.y + selection.height - totalHeight - 12,
    edge,
    Math.max(edge, viewport.height - totalHeight - edge),
  );
  return { x: insideX, y: insideY, placement: "inside" };
}

/** 把 RGB 数值转成大写的十六进制色值（比如 #1E1E1E）。 */
export function formatRgbHex(r: number, g: number, b: number): string {
  const toHex = (value: number) =>
    clamp(Math.round(Number.isFinite(value) ? value : 0), 0, 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** 计算放大镜在屏幕中的定位：优先右下，贴边时自动翻到左/上方并夹紧在视口内。 */
export function computeLoupePosition(
  cursor: Point,
  loupeSize: Size,
  viewport: Size,
  gap = 18,
  edge = 8,
): Point {
  const rightX = cursor.x + gap;
  const leftX = cursor.x - gap - loupeSize.width;
  const rawX = rightX + loupeSize.width + edge <= viewport.width ? rightX : leftX;

  const bottomY = cursor.y + gap;
  const topY = cursor.y - gap - loupeSize.height;
  const rawY = bottomY + loupeSize.height + edge <= viewport.height ? bottomY : topY;

  return {
    x: clamp(rawX, edge, Math.max(edge, viewport.width - loupeSize.width - edge)),
    y: clamp(rawY, edge, Math.max(edge, viewport.height - loupeSize.height - edge)),
  };
}

export type LoupeDrawSpec = {
  centerPx: Point;
  src: Rect;
  dst: Rect;
};

/**
 * 计算放大镜的源图裁剪区域和画布落点。
 * 靠近屏幕边缘时按缺口偏移画布落点，保证中心准星格子里的像素永远和当前取色像素 1:1 对齐。
 */
export function computeLoupeDrawSpec(
  pixelX: number,
  pixelY: number,
  imageSize: Size,
  sampleCells: number,
  canvasSize: number,
): LoupeDrawSpec {
  const maxW = Math.max(1, Math.round(imageSize.width));
  const maxH = Math.max(1, Math.round(imageSize.height));
  const cx = clamp(Math.round(pixelX), 0, maxW - 1);
  const cy = clamp(Math.round(pixelY), 0, maxH - 1);
  const half = Math.floor(sampleCells / 2);
  const cellPx = canvasSize / sampleCells;

  const idealLeft = cx - half;
  const idealTop = cy - half;
  const idealRight = idealLeft + sampleCells;
  const idealBottom = idealTop + sampleCells;

  const srcLeft = clamp(idealLeft, 0, maxW);
  const srcTop = clamp(idealTop, 0, maxH);
  const srcRight = clamp(idealRight, srcLeft, maxW);
  const srcBottom = clamp(idealBottom, srcTop, maxH);

  return {
    centerPx: { x: cx, y: cy },
    src: {
      x: srcLeft,
      y: srcTop,
      width: srcRight - srcLeft,
      height: srcBottom - srcTop,
    },
    dst: {
      x: (srcLeft - idealLeft) * cellPx,
      y: (srcTop - idealTop) * cellPx,
      width: (srcRight - srcLeft) * cellPx,
      height: (srcBottom - srcTop) * cellPx,
    },
  };
}
