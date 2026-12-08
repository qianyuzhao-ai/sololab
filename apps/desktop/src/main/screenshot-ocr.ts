import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ScreenshotOcrBox } from "../shared/screenshot.ts";
import { mt } from "./i18n/index.ts";

const execFileAsync = promisify(execFile);

export type RawOcrLine = {
  text: string;
  confidence: number;
  bbox: ScreenshotOcrBox;
};

export type MergedOcrBlock = {
  id: string;
  text: string;
  bbox: ScreenshotOcrBox;
  lineCount: number;
};

const CJK_BOUNDARY_RE = /[\u3000-\u303f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;

const JXA_VISION_OCR_SCRIPT = `
function run(argv) {
  ObjC.import("Foundation");
  ObjC.import("Vision");
  var imagePath = argv && argv.length > 0 ? String(argv[0]) : "";
  if (!imagePath) {
    return JSON.stringify({ ok: false, error: "missing path" });
  }
  var url = $.NSURL.fileURLWithPath(imagePath);
  var handler = $.VNImageRequestHandler.alloc.initWithURLOptions(url, $.NSDictionary.dictionary);
  var req = $.VNRecognizeTextRequest.alloc.init;
  req.recognitionLevel = $.VNRequestTextRecognitionLevelAccurate;
  req.usesLanguageCorrection = true;
  if (req.respondsToSelector("setAutomaticallyDetectsLanguage:")) {
    req.automaticallyDetectsLanguage = true;
  }
  req.recognitionLanguages = $(["zh-Hans", "zh-Hant", "en-US", "ja-JP", "ko-KR", "fr-FR", "de-DE", "es-ES"]);
  // 第二个参数必须传 $()（ObjC nil），不能传 null 或解引用 Ref()，否则 JXA 桥接会报错或返回失败。
  var ok = handler.performRequestsError($.NSArray.arrayWithObject(req), $());
  if (!ok) {
    return JSON.stringify({ ok: false, error: "performRequestsError failed" });
  }
  var results = req.results;
  var count = results ? Number(results.count) : 0;
  var lines = [];
  for (var i = 0; i < count; i++) {
    var obs = results.objectAtIndex(i);
    var top = obs.topCandidates(1);
    if (top && Number(top.count) > 0) {
      var cand = top.objectAtIndex(0);
      var text = ObjC.unwrap(cand.string);
      if (!text) continue;
      var box = obs.boundingBox;
      var x = Number(box.origin.x);
      var y = 1 - Number(box.origin.y) - Number(box.size.height);
      var w = Number(box.size.width);
      var h = Number(box.size.height);
      lines.push({
        text: text,
        confidence: Number(cand.confidence),
        x: x,
        y: y,
        width: w,
        height: h
      });
    }
  }
  return JSON.stringify({ ok: true, lines: lines });
}
`.trim();

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeBox(box: ScreenshotOcrBox): ScreenshotOcrBox {
  const x = clamp01(box.x);
  const y = clamp01(box.y);
  const right = clamp01(box.x + box.width);
  const bottom = clamp01(box.y + box.height);
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y),
  };
}

function joinLineText(prev: string, next: string): string {
  const a = prev.trimEnd();
  const b = next.trimStart();
  if (!a) return b;
  if (!b) return a;
  const lastChar = a.slice(-1);
  const firstChar = b.slice(0, 1);
  if (CJK_BOUNDARY_RE.test(lastChar) || CJK_BOUNDARY_RE.test(firstChar)) {
    return `${a}${b}`;
  }
  return `${a} ${b}`;
}

function shouldMergeLineIntoBlock(
  blockBbox: ScreenshotOcrBox,
  lastLine: ScreenshotOcrBox,
  line: ScreenshotOcrBox,
): boolean {
  const minH = Math.min(lastLine.height, line.height);
  if (minH <= 0) return false;

  const maxH = Math.max(lastLine.height, line.height);
  if (maxH / minH > 1.55) return false;

  // 竖直间距合理：允许轻微上下交叠，但不把同行左右两侧（负间距太大）或隔段行合并。
  const verticalGap = line.y - (lastLine.y + lastLine.height);
  if (verticalGap < -0.25 * minH || verticalGap > 0.85 * minH) {
    return false;
  }

  const blockRight = blockBbox.x + blockBbox.width;
  const lineRight = line.x + line.width;
  const overlap = Math.min(blockRight, lineRight) - Math.max(blockBbox.x, line.x);
  const minW = Math.min(blockBbox.width, line.width);
  const overlapRatio = minW > 0 ? overlap / minW : 0;
  if (overlapRatio < 0.35) return false;

  const leftDiff = Math.abs(blockBbox.x - line.x);
  const centerBlock = blockBbox.x + blockBbox.width / 2;
  const centerLine = line.x + line.width / 2;
  const centerDiff = Math.abs(centerBlock - centerLine);

  return leftDiff <= Math.max(minH * 2.0, 0.035) || centerDiff <= 0.025;
}

/**
 * 把 OCR 识别出的单行文字按排版位置合并成自然段落块，避免同段译文被拆成碎块。
 */
export function mergeOcrLinesIntoBlocks(lines: RawOcrLine[]): MergedOcrBlock[] {
  const cleaned = lines
    .map((item) => ({
      text: item.text.trim(),
      confidence: item.confidence,
      bbox: normalizeBox(item.bbox),
    }))
    .filter((item) => item.text.length > 0 && item.bbox.width > 0 && item.bbox.height > 0);

  cleaned.sort((a, b) => {
    const yDiff = a.bbox.y - b.bbox.y;
    if (Math.abs(yDiff) > 0.004) return yDiff;
    return a.bbox.x - b.bbox.x;
  });

  type WorkingBlock = {
    text: string;
    bbox: ScreenshotOcrBox;
    lastLine: ScreenshotOcrBox;
    lineCount: number;
  };

  const working: WorkingBlock[] = [];
  for (const item of cleaned) {
    let matchedIndex = -1;
    for (let i = working.length - 1; i >= 0; i -= 1) {
      const candidate = working[i];
      if (!candidate) continue;
      if (shouldMergeLineIntoBlock(candidate.bbox, candidate.lastLine, item.bbox)) {
        matchedIndex = i;
        break;
      }
    }

    if (matchedIndex === -1) {
      working.push({
        text: item.text,
        bbox: { ...item.bbox },
        lastLine: { ...item.bbox },
        lineCount: 1,
      });
      continue;
    }

    const block = working[matchedIndex];
    if (!block) continue;
    block.text = joinLineText(block.text, item.text);
    const left = Math.min(block.bbox.x, item.bbox.x);
    const top = Math.min(block.bbox.y, item.bbox.y);
    const right = Math.max(block.bbox.x + block.bbox.width, item.bbox.x + item.bbox.width);
    const bottom = Math.max(block.bbox.y + block.bbox.height, item.bbox.y + item.bbox.height);
    block.bbox = {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    };
    block.lastLine = { ...item.bbox };
    block.lineCount += 1;
  }

  return working.map((block, index) => ({
    id: `block-${index}`,
    text: block.text,
    bbox: block.bbox,
    lineCount: block.lineCount,
  }));
}

/**
 * 调用 macOS 原生 Vision 框架识别 PNG 截图里的文字和精确位置。
 */
export async function recognizeImageTextMacOS(
  pngBytes: Uint8Array,
  signal?: AbortSignal,
): Promise<RawOcrLine[]> {
  if (process.platform !== "darwin") {
    throw new Error(mt("screenshot.ocr.unsupportedOs"));
  }
  if (pngBytes.byteLength === 0) return [];
  signal?.throwIfAborted();

  const dir = await mkdtemp(join(tmpdir(), "sololab-ocr-"));
  const imagePath = join(dir, "frame.png");
  try {
    await writeFile(imagePath, pngBytes, { mode: 0o600 });
    const { stdout } = await execFileAsync(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", JXA_VISION_OCR_SCRIPT, "--", imagePath],
      {
        timeout: 20_000,
        maxBuffer: 10 * 1024 * 1024,
        signal,
      },
    );
    const parsed = JSON.parse(stdout.trim()) as {
      ok?: boolean;
      error?: string;
      lines?: Array<{
        text?: unknown;
        confidence?: unknown;
        x?: unknown;
        y?: unknown;
        width?: unknown;
        height?: unknown;
      }>;
    };
    if (!parsed.ok) {
      throw new Error(parsed.error || mt("screenshot.ocr.failed"));
    }
    const rawLines = Array.isArray(parsed.lines) ? parsed.lines : [];
    const result: RawOcrLine[] = [];
    for (const line of rawLines) {
      if (typeof line.text !== "string" || !line.text.trim()) continue;
      result.push({
        text: line.text,
        confidence: typeof line.confidence === "number" ? line.confidence : 1,
        bbox: normalizeBox({
          x: typeof line.x === "number" ? line.x : 0,
          y: typeof line.y === "number" ? line.y : 0,
          width: typeof line.width === "number" ? line.width : 0,
          height: typeof line.height === "number" ? line.height : 0,
        }),
      });
    }
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
