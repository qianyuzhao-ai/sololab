import { generateText } from "ai";
import type { ScreenshotTargetLanguage } from "../shared/ai.ts";
import type {
  ScreenshotOcrBox,
  ScreenshotTranslateBlock,
  ScreenshotTranslateRequest,
  ScreenshotTranslateResult,
} from "../shared/screenshot.ts";
import type { AIResolvedCredentials } from "./ai-settings.ts";
import { mt } from "./i18n/index.ts";
import { createAIMessageModel } from "./notes-ai-model.ts";
import {
  mergeOcrLinesIntoBlocks,
  type RawOcrLine,
  recognizeImageTextMacOS,
} from "./screenshot-ocr.ts";

function targetLanguageInstruction(target: ScreenshotTargetLanguage): string {
  switch (target) {
    case "zh-CN":
      return "将全部文本翻译为自然流畅的简体中文。";
    case "en":
      return "Translate all text into natural, idiomatic English.";
    case "ja":
      return "すべてのテキストを自然な日本語に翻訳してください。";
    case "ko":
      return "모든 텍스트를 자연스러운 한국어로 번역해 주세요.";
    default:
      return "自动判断：若原文主要是中文，则翻译为自然地道的英文；若原文主要是外文（英文/日文/韩文等），则全部翻译为自然流畅的简体中文。";
  }
}

function shouldDisableThinking(provider: string, model: string): boolean {
  if (provider !== "dashscope" && provider !== "custom") return false;
  const normalized = model.trim();
  if (/asr|tts|audio/i.test(normalized)) return false;
  return /^qwen(?:3(?:\.\d+)?|4)(?:-|$)|^qwen-(?:flash|plus)(?:-|$)/i.test(normalized);
}

function isEnableThinkingUnsupportedError(status: number, rawText: string): boolean {
  return (
    status === 400 &&
    /NotSupportEnableThinking|not support.*enable_thinking|unknown.*enable_thinking|unrecognized.*enable_thinking|extra_forbidden/i.test(
      rawText,
    )
  );
}

/**
 * 包装 fetch：阿里云百炼等混合思考模型默认可能先输出大量思考过程，翻译/测试场景自动关闭思考；
 * 若上游模型报错不支持 `enable_thinking`，自动去掉该字段重试一次。
 */
function createProviderFetch(
  provider: string,
  model: string,
  baseFetch: typeof fetch = fetch,
): typeof fetch {
  if (!shouldDisableThinking(provider, model)) return baseFetch;

  return (async (input, init) => {
    if (!init?.body || typeof init.body !== "string") {
      return baseFetch(input, init);
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return baseFetch(input, init);
    }

    const withThinkingOff = JSON.stringify({ ...parsed, enable_thinking: false });
    const first = await baseFetch(input, { ...init, body: withThinkingOff });
    if (first.ok) return first;

    const clonedText = await first
      .clone()
      .text()
      .catch(() => "");
    if (isEnableThinkingUnsupportedError(first.status, clonedText)) {
      return baseFetch(input, init);
    }
    return first;
  }) as typeof fetch;
}

function extractJsonObjectText(rawText: string): string {
  const withoutThinking = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = withoutThinking.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? withoutThinking).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

export function parseTranslationResponse(rawText: string): Array<{ id: number; text: string }> {
  const jsonText = extractJsonObjectText(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(mt("screenshot.translate.parseFailed"));
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray((parsed as { translations?: unknown }).translations)
  ) {
    throw new Error(mt("screenshot.translate.missingTranslations"));
  }
  const list = (parsed as { translations: unknown[] }).translations;
  const out: Array<{ id: number; text: string }> = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as { id?: unknown; text?: unknown };
    const id = typeof row.id === "number" ? row.id : Number(row.id);
    if (!Number.isFinite(id) || typeof row.text !== "string") continue;
    out.push({ id, text: row.text.trim() });
  }
  return out;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeVisionBbox(rawBbox: unknown): ScreenshotOcrBox | null {
  if (Array.isArray(rawBbox) && rawBbox.length === 4) {
    const nums = rawBbox.map((item) => Number(item));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    const scale = nums.some((n) => n > 1.5) ? 1000 : 1;
    const x1 = clamp01((nums[0] ?? 0) / scale);
    const y1 = clamp01((nums[1] ?? 0) / scale);
    const x2 = clamp01((nums[2] ?? 0) / scale);
    const y2 = clamp01((nums[3] ?? 0) / scale);
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.max(0, Math.max(x1, x2) - left);
    const height = Math.max(0, Math.max(y1, y2) - top);
    if (width <= 0 || height <= 0) return null;
    return { x: left, y: top, width, height };
  }
  if (rawBbox && typeof rawBbox === "object") {
    const box = rawBbox as { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
    const x = Number(box.x);
    const y = Number(box.y);
    const width = Number(box.width);
    const height = Number(box.height);
    if ([x, y, width, height].some((n) => !Number.isFinite(n))) return null;
    const scale = [x, y, width, height].some((n) => n > 1.5) ? 1000 : 1;
    const normX = clamp01(x / scale);
    const normY = clamp01(y / scale);
    const normW = Math.max(0, Math.min(1 - normX, width / scale));
    const normH = Math.max(0, Math.min(1 - normY, height / scale));
    if (normW <= 0 || normH <= 0) return null;
    return { x: normX, y: normY, width: normW, height: normH };
  }
  return null;
}

export function parseVisionTranslationResponse(
  rawText: string,
): Array<{ originalText: string; translatedText: string; bbox: ScreenshotOcrBox }> {
  const jsonText = extractJsonObjectText(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(mt("screenshot.translate.visionParseFailed"));
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray((parsed as { blocks?: unknown }).blocks)
  ) {
    throw new Error(mt("screenshot.translate.missingBlocks"));
  }
  const rawBlocks = (parsed as { blocks: unknown[] }).blocks;
  const out: Array<{ originalText: string; translatedText: string; bbox: ScreenshotOcrBox }> = [];
  for (const item of rawBlocks) {
    if (!item || typeof item !== "object") continue;
    const row = item as {
      text?: unknown;
      originalText?: unknown;
      translated?: unknown;
      translatedText?: unknown;
      bbox?: unknown;
    };
    const originalText =
      typeof row.originalText === "string"
        ? row.originalText.trim()
        : typeof row.text === "string"
          ? row.text.trim()
          : "";
    const translatedText =
      typeof row.translatedText === "string"
        ? row.translatedText.trim()
        : typeof row.translated === "string"
          ? row.translated.trim()
          : "";
    const bbox = normalizeVisionBbox(row.bbox);
    if (!translatedText || !bbox) continue;
    out.push({
      originalText: originalText || translatedText,
      translatedText,
      bbox,
    });
  }
  return out;
}

export type TranslateScreenshotOptions = {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  ocrFn?: (pngBytes: Uint8Array, signal?: AbortSignal) => Promise<RawOcrLine[]>;
  generateTextFn?: typeof generateText;
};

/**
 * 翻译截图中的文字并返回带原位坐标的译文块。
 * 优先走 macOS 原生 Vision OCR（精准、无多模态坐标幻觉），异常或非 macOS 环境自动回退多模态视觉模型。
 */
export async function translateScreenshot(
  credentials: AIResolvedCredentials,
  request: ScreenshotTranslateRequest,
  options: TranslateScreenshotOptions = {},
): Promise<ScreenshotTranslateResult> {
  const targetLanguage = request.targetLanguage ?? "auto";
  const signal = options.signal;
  signal?.throwIfAborted();

  const fetchImpl = createProviderFetch(credentials.provider, credentials.model, options.fetchImpl);
  const model = createAIMessageModel(credentials, fetchImpl);
  const runGenerateText = options.generateTextFn ?? generateText;
  const runOcr = options.ocrFn ?? recognizeImageTextMacOS;

  let ocrLines: RawOcrLine[] | undefined;
  try {
    ocrLines = await runOcr(request.pngBytes, signal);
  } catch (ocrError) {
    if (signal?.aborted) throw ocrError;
    ocrLines = undefined;
  }

  if (ocrLines) {
    const mergedBlocks = mergeOcrLinesIntoBlocks(ocrLines);
    if (mergedBlocks.length === 0) {
      return { blocks: [], engine: "vision-ocr", targetLanguage };
    }

    const payloadItems = mergedBlocks.map((block, index) => ({
      id: index,
      text: block.text,
    }));

    const prompt = [
      "你是截图文字翻译助手。请逐条翻译下面 JSON 数组里的文本块。",
      `翻译要求：${targetLanguageInstruction(targetLanguage)}`,
      "规则：",
      "1. 保留专有名词、代码标识符、URL 和数字，不要添加多余解释。",
      "2. 如果某条本身已经是目标语言且无需翻译，直接原样返回即可。",
      "3. 严格只输出 JSON 对象，格式如下，不要加 Markdown 代码块或任何说明文字：",
      '{"translations":[{"id":0,"text":"译文"}]}',
      "",
      `待翻译文本块：${JSON.stringify(payloadItems)}`,
    ].join("\n");

    const response = await runGenerateText({
      model,
      prompt,
      maxRetries: 0,
      maxOutputTokens: 4096,
      ...(signal ? { abortSignal: signal } : {}),
    });

    const parsedTranslations = parseTranslationResponse(response.text);
    const byId = new Map(parsedTranslations.map((item) => [item.id, item.text]));
    if (byId.size === 0) {
      throw new Error(mt("screenshot.translate.emptyResult"));
    }

    const blocks: ScreenshotTranslateBlock[] = mergedBlocks.map((block, index) => ({
      id: block.id,
      originalText: block.text,
      translatedText: byId.get(index) || block.text,
      bbox: block.bbox,
      lineCount: block.lineCount,
    }));

    return { blocks, engine: "vision-ocr", targetLanguage };
  }

  // 回退路径：直接把图片发给多模态视觉模型同时识别并翻译。
  const visionPrompt = [
    "请识别这张截图中的所有可读文字区域，并将其翻译后返回。",
    `翻译要求：${targetLanguageInstruction(targetLanguage)}`,
    "请严格只输出 JSON 对象，每个文字块给出原文字、译文以及归一化边界框 [x1, y1, x2, y2]（取值范围 0 到 1000，左上角为 [0,0]）：",
    '{"blocks":[{"text":"原文","translated":"译文","bbox":[100,120,400,180]}]}',
  ].join("\n");

  try {
    const response = await runGenerateText({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", image: request.pngBytes, mediaType: "image/png" },
            { type: "text", text: visionPrompt },
          ],
        },
      ],
      maxRetries: 0,
      maxOutputTokens: 4096,
      ...(signal ? { abortSignal: signal } : {}),
    });

    const parsed = parseVisionTranslationResponse(response.text);
    const blocks: ScreenshotTranslateBlock[] = parsed.map((item, index) => ({
      id: `vision-${index}`,
      originalText: item.originalText,
      translatedText: item.translatedText,
      bbox: item.bbox,
      lineCount: 1,
    }));
    return { blocks, engine: "vision-llm", targetLanguage };
  } catch (error) {
    if (signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (/image|vision|multimodal|media|content.*type|not support/i.test(message)) {
      throw new Error(mt("screenshot.translate.noVisionSupport"));
    }
    throw error;
  }
}

export async function testScreenshotTranslateConnection(
  credentials: AIResolvedCredentials,
  options: { fetchImpl?: typeof fetch; generateTextFn?: typeof generateText } = {},
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const fetchImpl = createProviderFetch(
      credentials.provider,
      credentials.model,
      options.fetchImpl,
    );
    const model = createAIMessageModel(credentials, fetchImpl);
    const runGenerateText = options.generateTextFn ?? generateText;
    const result = await runGenerateText({
      model,
      prompt: '将 "Hello world" 翻译为简体中文，只输出译文。',
      maxRetries: 0,
      maxOutputTokens: 64,
      abortSignal: controller.signal,
    });
    if (!result.text.trim()) {
      throw new Error(mt("screenshot.translate.testEmpty"));
    }
  } finally {
    clearTimeout(timer);
  }
}

/** 管理进行中的截屏翻译任务，便于切换目标语言或取消截屏时即时中止请求。 */
export class ScreenshotTranslateJobs {
  readonly #controllers = new Map<string, AbortController>();

  startController(captureId: string): AbortController {
    this.cancel(captureId);
    const controller = new AbortController();
    this.#controllers.set(captureId, controller);
    return controller;
  }

  finishController(captureId: string, controller: AbortController): void {
    if (this.#controllers.get(captureId) === controller) {
      this.#controllers.delete(captureId);
    }
  }

  cancel(captureId: string): void {
    const existing = this.#controllers.get(captureId);
    if (!existing) return;
    this.#controllers.delete(captureId);
    existing.abort();
  }

  cancelAll(): void {
    for (const controller of this.#controllers.values()) {
      controller.abort();
    }
    this.#controllers.clear();
  }
}
