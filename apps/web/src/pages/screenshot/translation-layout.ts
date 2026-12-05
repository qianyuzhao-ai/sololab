import type { Rect } from "./types.ts";

export type ImageDataLike = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

export type SampledBlockColors = {
  background: string;
  foreground: string;
  bgRgb: [number, number, number];
};

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function wcagContrastRatio(
  rgb1: [number, number, number],
  rgb2: [number, number, number],
): number {
  const l1 = relativeLuminance(rgb1[0], rgb1[1], rgb1[2]);
  const l2 = relativeLuminance(rgb2[0], rgb2[1], rgb2[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function toRgbString(rgb: [number, number, number]): string {
  return `rgb(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])})`;
}

/**
 * 采样文字块外围 2–3px 的中位数底色与框内高对比度前景色，让原位译文融入原图背景。
 */
export function sampleBlockColors(imageData: ImageDataLike, pixelRect: Rect): SampledBlockColors {
  const { data, width, height } = imageData;
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return { background: "rgb(255, 255, 255)", foreground: "#111827", bgRgb: [255, 255, 255] };
  }

  const rx = Math.max(0, Math.min(width - 1, Math.floor(pixelRect.x)));
  const ry = Math.max(0, Math.min(height - 1, Math.floor(pixelRect.y)));
  const rRight = Math.max(rx + 1, Math.min(width, Math.ceil(pixelRect.x + pixelRect.width)));
  const rBottom = Math.max(ry + 1, Math.min(height, Math.ceil(pixelRect.y + pixelRect.height)));

  const pad = 3;
  const ox1 = Math.max(0, rx - pad);
  const oy1 = Math.max(0, ry - pad);
  const ox2 = Math.min(width, rRight + pad);
  const oy2 = Math.min(height, rBottom + pad);

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  for (let y = oy1; y < oy2; y += 1) {
    for (let x = ox1; x < ox2; x += 1) {
      const insideInner = x >= rx && x < rRight && y >= ry && y < rBottom;
      if (insideInner) continue;
      const idx = (y * width + x) * 4;
      rs.push(data[idx] ?? 255);
      gs.push(data[idx + 1] ?? 255);
      bs.push(data[idx + 2] ?? 255);
    }
  }

  // 如果框贴满整张图导致外圈无像素，回退读取框内四边像素。
  if (rs.length === 0) {
    for (let y = ry; y < rBottom; y += 1) {
      for (let x = rx; x < rRight; x += 1) {
        if (x === rx || x === rRight - 1 || y === ry || y === rBottom - 1) {
          const idx = (y * width + x) * 4;
          rs.push(data[idx] ?? 255);
          gs.push(data[idx + 1] ?? 255);
          bs.push(data[idx + 2] ?? 255);
        }
      }
    }
  }

  const bgRgb: [number, number, number] =
    rs.length > 0 ? [median(rs), median(gs), median(bs)] : [255, 255, 255];
  const background = toRgbString(bgRgb);
  const bgLum = relativeLuminance(bgRgb[0], bgRgb[1], bgRgb[2]);

  // 从框内提取与背景色差异最大的前 25% 像素作为候选文字颜色。
  const innerW = Math.max(1, rRight - rx);
  const innerH = Math.max(1, rBottom - ry);
  const step = innerW * innerH > 2500 ? 2 : 1;
  const candidates: Array<{ dist: number; r: number; g: number; b: number }> = [];

  for (let y = ry; y < rBottom; y += step) {
    for (let x = rx; x < rRight; x += step) {
      const idx = (y * width + x) * 4;
      const r = data[idx] ?? 0;
      const g = data[idx + 1] ?? 0;
      const b = data[idx + 2] ?? 0;
      const dist = (r - bgRgb[0]) ** 2 + (g - bgRgb[1]) ** 2 + (b - bgRgb[2]) ** 2;
      candidates.push({ dist, r, g, b });
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.dist - a.dist);
    const topCount = Math.max(1, Math.ceil(candidates.length * 0.25));
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < topCount; i += 1) {
      const c = candidates[i];
      if (!c) continue;
      sumR += c.r;
      sumG += c.g;
      sumB += c.b;
    }
    const fgRgb: [number, number, number] = [sumR / topCount, sumG / topCount, sumB / topCount];
    if (wcagContrastRatio(fgRgb, bgRgb) >= 4.5) {
      return { background, foreground: toRgbString(fgRgb), bgRgb };
    }
  }

  return {
    background,
    foreground: bgLum > 0.35 ? "#111827" : "#f9fafb",
    bgRgb,
  };
}

const CJK_OR_PUNCT_TOKEN_RE = /[\u3000-\u303f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;

function tokenizeMixedText(line: string): string[] {
  const tokens: string[] = [];
  let buffer = "";
  let mode: "space" | "word" | null = null;

  const flush = () => {
    if (buffer) {
      tokens.push(buffer);
      buffer = "";
      mode = null;
    }
  };

  for (const char of line) {
    if (char === " " || char === "\t") {
      if (mode !== "space") flush();
      mode = "space";
      buffer += char;
    } else if (CJK_OR_PUNCT_TOKEN_RE.test(char)) {
      flush();
      tokens.push(char);
    } else {
      if (mode !== "word") flush();
      mode = "word";
      buffer += char;
    }
  }
  flush();
  return tokens;
}

/** 支持中英混排自动换行与超长词断行。 */
export function wrapMixedText(
  text: string,
  maxWidth: number,
  measureWidth: (segment: string) => number,
): string[] {
  const safeMax = Math.max(8, maxWidth);
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push("");
      continue;
    }
    const tokens = tokenizeMixedText(para);
    let current = "";

    for (const token of tokens) {
      const isSpace = /^\s+$/.test(token);
      if (!current && isSpace) continue;

      const candidate = current + token;
      if (measureWidth(candidate) <= safeMax) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current.trimEnd());
        current = "";
      }

      if (isSpace) continue;

      // 单个英文词或 URL 超过整行宽度时按字符强制折行。
      if (measureWidth(token) > safeMax) {
        let piece = "";
        for (const ch of token) {
          if (piece && measureWidth(piece + ch) > safeMax) {
            lines.push(piece);
            piece = ch;
          } else {
            piece += ch;
          }
        }
        current = piece;
      } else {
        current = token;
      }
    }

    if (current.trimEnd()) {
      lines.push(current.trimEnd());
    }
  }

  return lines.length > 0 ? lines : [""];
}

/** 从初始字号向下自适应缩放，直到多行译文完整落入目标框高度（最小 10px）。 */
export function fitTextInBox(
  text: string,
  boxWidth: number,
  boxHeight: number,
  initialFontSize: number,
  measureWidth: (segment: string, fontSize: number) => number,
): { fontSize: number; lineHeight: number; lines: string[] } {
  const startSize = Math.max(10, Math.round(initialFontSize));
  const minSize = 10;

  for (let fontSize = startSize; fontSize >= minSize; fontSize -= 1) {
    const lineHeight = Math.round(fontSize * 1.25);
    const lines = wrapMixedText(text, boxWidth, (segment) => measureWidth(segment, fontSize));
    if (lines.length * lineHeight <= boxHeight || fontSize === minSize) {
      return { fontSize, lineHeight, lines };
    }
  }

  return { fontSize: minSize, lineHeight: Math.round(minSize * 1.25), lines: [text] };
}
