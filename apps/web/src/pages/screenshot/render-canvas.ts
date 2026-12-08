import type { ScreenshotTranslateBlock } from "@sololab/desktop/api";
import { t } from "../../lib/i18n/index.ts";
import { fitTextInBox, type SampledBlockColors, sampleBlockColors } from "./translation-layout.ts";
import type { AnnotationItem, Point, Rect } from "./types.ts";

const ANNOTATION_FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';

export type ColorSampleCache = Map<string, SampledBlockColors>;

function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/** 生成与原图同尺寸的离屏马赛克纹理，保证预览与导出颗粒度一致。 */
export function createPixelatedCanvas(
  sourceImage: HTMLImageElement,
  logicalWidth: number,
  logicalHeight: number,
  blockSize = 10,
): HTMLCanvasElement {
  const cell = Math.max(6, Math.round(blockSize));
  const smallW = Math.max(1, Math.floor(logicalWidth / cell));
  const smallH = Math.max(1, Math.floor(logicalHeight / cell));
  const small = createOffscreenCanvas(smallW, smallH);
  const smallCtx = small.getContext("2d");
  if (smallCtx) {
    smallCtx.drawImage(sourceImage, 0, 0, smallW, smallH);
  }

  const full = createOffscreenCanvas(logicalWidth, logicalHeight);
  const fullCtx = full.getContext("2d");
  if (fullCtx) {
    fullCtx.imageSmoothingEnabled = false;
    fullCtx.drawImage(small, 0, 0, logicalWidth, logicalHeight);
  }
  return full;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function strokeSmoothPath(ctx: CanvasRenderingContext2D, points: Point[]) {
  if (points.length === 0) return;
  const first = points[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  if (points.length === 1) {
    ctx.lineTo(first.x + 0.01, first.y + 0.01);
    return;
  }
  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i];
    const next = points[i + 1];
    if (!curr || !next) continue;
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }
  const last = points[points.length - 1];
  if (last) {
    ctx.lineTo(last.x, last.y);
  }
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  strokeWidth: number,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  const angle = Math.atan2(dy, dx);
  const headLen = Math.min(len * 0.65, Math.max(12, strokeWidth * 4.2));
  const headAngle = Math.PI / 7;
  const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.72);
  const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.72);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - headAngle),
    y2 - headLen * Math.sin(angle - headAngle),
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + headAngle),
    y2 - headLen * Math.sin(angle + headAngle),
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function resolveCropBlockColors(
  sourceImage: HTMLImageElement,
  cropRect: Rect,
  scaleFactor: number,
  blocks: ScreenshotTranslateBlock[],
  colorCache: ColorSampleCache,
): Map<string, SampledBlockColors> {
  const result = new Map<string, SampledBlockColors>();
  if (blocks.length === 0) return result;

  const cacheScope = `${Math.round(cropRect.x)},${Math.round(cropRect.y)},${Math.round(cropRect.width)},${Math.round(cropRect.height)}`;
  const missing = blocks.filter((b) => !colorCache.has(`${cacheScope}:${b.id}`));

  let cropImageData: ImageData | undefined;
  if (missing.length > 0) {
    const pxW = Math.max(1, Math.round(cropRect.width * scaleFactor));
    const pxH = Math.max(1, Math.round(cropRect.height * scaleFactor));
    const sampleCanvas = createOffscreenCanvas(pxW, pxH);
    const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    if (sampleCtx) {
      sampleCtx.drawImage(
        sourceImage,
        cropRect.x * scaleFactor,
        cropRect.y * scaleFactor,
        pxW,
        pxH,
        0,
        0,
        pxW,
        pxH,
      );
      cropImageData = sampleCtx.getImageData(0, 0, pxW, pxH);
    }
  }

  for (const block of blocks) {
    const key = `${cacheScope}:${block.id}`;
    let sampled = colorCache.get(key);
    if (!sampled && cropImageData) {
      sampled = sampleBlockColors(cropImageData, {
        x: block.bbox.x * cropImageData.width,
        y: block.bbox.y * cropImageData.height,
        width: block.bbox.width * cropImageData.width,
        height: block.bbox.height * cropImageData.height,
      });
      colorCache.set(key, sampled);
    }
    if (sampled) {
      result.set(block.id, sampled);
    }
  }

  return result;
}

/** 在画布选区内原位覆盖绘制译文贴片（背景采样 + 自适应字号与换行）。 */
export function renderTranslationOverlay(
  ctx: CanvasRenderingContext2D,
  sourceImage: HTMLImageElement,
  cropRect: Rect,
  scaleFactor: number,
  blocks: ScreenshotTranslateBlock[],
  colorCache: ColorSampleCache,
) {
  if (blocks.length === 0) return;
  const colorMap = resolveCropBlockColors(sourceImage, cropRect, scaleFactor, blocks, colorCache);

  ctx.save();
  ctx.textBaseline = "top";

  for (const block of blocks) {
    const boxX = cropRect.x + block.bbox.x * cropRect.width;
    const boxY = cropRect.y + block.bbox.y * cropRect.height;
    const boxW = Math.max(16, block.bbox.width * cropRect.width);
    const boxH = Math.max(14, block.bbox.height * cropRect.height);

    const colors = colorMap.get(block.id) ?? {
      background: "rgb(255, 255, 255)",
      foreground: "#111827",
      bgRgb: [255, 255, 255] as [number, number, number],
    };

    const padX = 4;
    const padY = 2;
    const innerW = Math.max(12, boxW - padX * 2);
    const innerH = Math.max(10, boxH - padY * 2);
    const estimatedInitialSize = Math.min(
      30,
      Math.max(11, Math.round((boxH / Math.max(1, block.lineCount)) * 0.72)),
    );

    const fitted = fitTextInBox(
      block.translatedText,
      innerW,
      innerH,
      estimatedInitialSize,
      (segment, fontSize) => {
        ctx.font = `500 ${fontSize}px ${ANNOTATION_FONT_FAMILY}`;
        return ctx.measureText(segment).width;
      },
    );

    const neededH = fitted.lines.length * fitted.lineHeight + padY * 2;
    const patchX = boxX - 2;
    const patchY = boxY - 1;
    const patchW = boxW + 4;
    const patchH = Math.max(boxH + 2, Math.min(neededH, boxH + fitted.lineHeight * 1.5));

    ctx.fillStyle = colors.background;
    drawRoundedRectPath(ctx, patchX, patchY, patchW, patchH, 4);
    ctx.fill();

    ctx.save();
    drawRoundedRectPath(ctx, patchX, patchY, patchW, patchH, 4);
    ctx.clip();
    ctx.fillStyle = colors.foreground;
    ctx.font = `500 ${fitted.fontSize}px ${ANNOTATION_FONT_FAMILY}`;
    const totalTextH = fitted.lines.length * fitted.lineHeight;
    const startY = patchY + Math.max(padY, (patchH - totalTextH) / 2);

    for (let i = 0; i < fitted.lines.length; i += 1) {
      const line = fitted.lines[i];
      if (line === undefined) continue;
      ctx.fillText(line, boxX + padX - 1, startY + i * fitted.lineHeight);
    }
    ctx.restore();
  }

  ctx.restore();
}

/** 按创建顺序绘制全部分析与标注元素（预览和导出共用同一路径逻辑）。 */
export function renderAnnotations(
  ctx: CanvasRenderingContext2D,
  annotations: AnnotationItem[],
  pixelatedCanvas: HTMLCanvasElement,
  mosaicMaskCanvas: HTMLCanvasElement,
) {
  const maskCtx = mosaicMaskCanvas.getContext("2d");

  for (const item of annotations) {
    switch (item.kind) {
      case "mosaic": {
        if (!maskCtx || item.points.length === 0) break;
        maskCtx.save();
        maskCtx.setTransform(1, 0, 0, 1, 0, 0);
        maskCtx.clearRect(0, 0, mosaicMaskCanvas.width, mosaicMaskCanvas.height);
        maskCtx.globalCompositeOperation = "source-over";
        maskCtx.strokeStyle = "#000000";
        maskCtx.lineWidth = item.brushSize;
        maskCtx.lineCap = "round";
        maskCtx.lineJoin = "round";
        strokeSmoothPath(maskCtx, item.points);
        maskCtx.stroke();

        maskCtx.globalCompositeOperation = "source-in";
        maskCtx.drawImage(pixelatedCanvas, 0, 0);
        maskCtx.restore();

        ctx.drawImage(mosaicMaskCanvas, 0, 0);
        break;
      }
      case "rect": {
        ctx.save();
        ctx.strokeStyle = item.color;
        ctx.lineWidth = item.strokeWidth;
        ctx.lineJoin = "round";
        ctx.strokeRect(item.x, item.y, item.width, item.height);
        ctx.restore();
        break;
      }
      case "ellipse": {
        const rx = Math.abs(item.width) / 2;
        const ry = Math.abs(item.height) / 2;
        if (rx < 0.5 || ry < 0.5) break;
        const cx = item.x + item.width / 2;
        const cy = item.y + item.height / 2;
        ctx.save();
        ctx.strokeStyle = item.color;
        ctx.lineWidth = item.strokeWidth;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "arrow": {
        drawArrow(ctx, item.x1, item.y1, item.x2, item.y2, item.color, item.strokeWidth);
        break;
      }
      case "pen": {
        if (item.points.length === 0) break;
        ctx.save();
        ctx.strokeStyle = item.color;
        ctx.fillStyle = item.color;
        ctx.lineWidth = item.strokeWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (item.points.length === 1) {
          const p = item.points[0];
          if (p) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, item.strokeWidth / 2, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          strokeSmoothPath(ctx, item.points);
          ctx.stroke();
        }
        ctx.restore();
        break;
      }
      case "text": {
        if (!item.text.trim()) break;
        ctx.save();
        ctx.fillStyle = item.color;
        ctx.font = `500 ${item.fontSize}px ${ANNOTATION_FONT_FAMILY}`;
        ctx.textBaseline = "top";
        const lineHeight = Math.round(item.fontSize * 1.3);
        const lines = item.text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i];
          if (line !== undefined) {
            ctx.fillText(line, item.x, item.y + i * lineHeight);
          }
        }
        ctx.restore();
        break;
      }
    }
  }
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error(t("screenshot.error.pngFailed")));
    }, "image/png");
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/** 只裁剪纯净原图区域（不含标注与译文），专供 OCR 与翻译。 */
export async function exportRawCropPng(
  sourceImage: HTMLImageElement,
  cropRect: Rect,
  scaleFactor: number,
): Promise<Uint8Array> {
  const pixelW = Math.max(1, Math.round(cropRect.width * scaleFactor));
  const pixelH = Math.max(1, Math.round(cropRect.height * scaleFactor));
  const canvas = createOffscreenCanvas(pixelW, pixelH);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("screenshot.error.offscreenCanvas"));
  ctx.drawImage(
    sourceImage,
    cropRect.x * scaleFactor,
    cropRect.y * scaleFactor,
    pixelW,
    pixelH,
    0,
    0,
    pixelW,
    pixelH,
  );
  return canvasToPngBytes(canvas);
}

/** 按原生 Retina 像素尺寸合成「原图 + 译文覆盖（若开启）+ 全部标注」并导出 PNG。 */
export async function exportCroppedPng(options: {
  sourceImage: HTMLImageElement;
  cropRect: Rect;
  logicalWidth: number;
  logicalHeight: number;
  scaleFactor: number;
  annotations: AnnotationItem[];
  translationBlocks: ScreenshotTranslateBlock[];
  showTranslation: boolean;
  colorCache: ColorSampleCache;
}): Promise<Uint8Array> {
  const {
    sourceImage,
    cropRect,
    logicalWidth,
    logicalHeight,
    scaleFactor,
    annotations,
    translationBlocks,
    showTranslation,
    colorCache,
  } = options;
  const pixelW = Math.max(1, Math.round(cropRect.width * scaleFactor));
  const pixelH = Math.max(1, Math.round(cropRect.height * scaleFactor));
  const canvas = createOffscreenCanvas(pixelW, pixelH);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("screenshot.error.exportCanvas"));

  ctx.drawImage(
    sourceImage,
    cropRect.x * scaleFactor,
    cropRect.y * scaleFactor,
    pixelW,
    pixelH,
    0,
    0,
    pixelW,
    pixelH,
  );

  ctx.save();
  ctx.scale(scaleFactor, scaleFactor);
  ctx.translate(-cropRect.x, -cropRect.y);

  if (showTranslation && translationBlocks.length > 0) {
    renderTranslationOverlay(
      ctx,
      sourceImage,
      cropRect,
      scaleFactor,
      translationBlocks,
      colorCache,
    );
  }

  if (annotations.length > 0) {
    const pixelated = createPixelatedCanvas(sourceImage, logicalWidth, logicalHeight);
    const mask = createOffscreenCanvas(logicalWidth, logicalHeight);
    renderAnnotations(ctx, annotations, pixelated, mask);
  }

  ctx.restore();
  return canvasToPngBytes(canvas);
}
