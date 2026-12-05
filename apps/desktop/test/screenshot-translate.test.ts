import { describe, expect, it } from "vitest";
import { mergeOcrLinesIntoBlocks, type RawOcrLine } from "../src/main/screenshot-ocr.ts";
import {
  parseTranslationResponse,
  parseVisionTranslationResponse,
  translateScreenshot,
} from "../src/main/screenshot-translate.ts";

describe("OCR 段落合并", () => {
  it("merges wrapped lines of the same paragraph and keeps column/title separation", () => {
    const lines: RawOcrLine[] = [
      // 大标题（高 0.06）
      {
        text: "Welcome to SoloLab",
        confidence: 0.99,
        bbox: { x: 0.1, y: 0.05, width: 0.4, height: 0.06 },
      },
      // 左栏两行正文（高 0.02）
      {
        text: "This is the first line",
        confidence: 0.98,
        bbox: { x: 0.1, y: 0.16, width: 0.3, height: 0.02 },
      },
      {
        text: "of the same paragraph.",
        confidence: 0.97,
        bbox: { x: 0.1, y: 0.19, width: 0.25, height: 0.02 },
      },
      // 右栏同高度正文（x 错开，无水平重叠，不应合并）
      {
        text: "Right column item",
        confidence: 0.96,
        bbox: { x: 0.6, y: 0.16, width: 0.25, height: 0.02 },
      },
      // 中文两行段落（中日韩之间不加多余空格）
      {
        text: "这是第一行",
        confidence: 0.99,
        bbox: { x: 0.1, y: 0.3, width: 0.2, height: 0.022 },
      },
      {
        text: "中文内容",
        confidence: 0.99,
        bbox: { x: 0.1, y: 0.33, width: 0.16, height: 0.022 },
      },
    ];

    const blocks = mergeOcrLinesIntoBlocks(lines);
    expect(blocks).toHaveLength(4);
    expect(blocks[0]?.text).toBe("Welcome to SoloLab");
    expect(blocks[1]?.text).toBe("This is the first line of the same paragraph.");
    expect(blocks[1]?.lineCount).toBe(2);
    expect(blocks[1]?.bbox.x).toBeCloseTo(0.1, 6);
    expect(blocks[1]?.bbox.y).toBeCloseTo(0.16, 6);
    expect(blocks[1]?.bbox.width).toBeCloseTo(0.3, 6);
    expect(blocks[1]?.bbox.height).toBeCloseTo(0.05, 6);
    expect(blocks[2]?.text).toBe("Right column item");
    expect(blocks[3]?.text).toBe("这是第一行中文内容");
    expect(blocks[3]?.lineCount).toBe(2);
    expect(blocks[3]?.bbox.x).toBeCloseTo(0.1, 6);
    expect(blocks[3]?.bbox.y).toBeCloseTo(0.3, 6);
    expect(blocks[3]?.bbox.width).toBeCloseTo(0.2, 6);
    expect(blocks[3]?.bbox.height).toBeCloseTo(0.052, 6);
  });
});

describe("翻译响应解析与调用链路", () => {
  it("parses JSON wrapped in markdown fences and think tags", () => {
    const raw = `<think>thinking...</think>
\`\`\`json
{"translations":[{"id":0,"text":"你好"},{"id":"1","text":"世界"}]}
\`\`\``;
    expect(parseTranslationResponse(raw)).toEqual([
      { id: 0, text: "你好" },
      { id: 1, text: "世界" },
    ]);
    expect(() => parseTranslationResponse("not json")).toThrow("格式异常");
  });

  it("normalizes 0-1000 vision fallback bounding boxes", () => {
    const raw = `{"blocks":[{"text":"Hello","translated":"你好","bbox":[100,200,500,300]}]}`;
    const parsed = parseVisionTranslationResponse(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.originalText).toBe("Hello");
    expect(parsed[0]?.translatedText).toBe("你好");
    expect(parsed[0]?.bbox.x).toBeCloseTo(0.1, 6);
    expect(parsed[0]?.bbox.y).toBeCloseTo(0.2, 6);
    expect(parsed[0]?.bbox.width).toBeCloseTo(0.4, 6);
    expect(parsed[0]?.bbox.height).toBeCloseTo(0.1, 6);
  });

  it("translates via vision-ocr primary path and skips LLM when OCR finds no text", async () => {
    const creds = {
      provider: "dashscope" as const,
      model: "qwen-flash",
      baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      apiKey: "sk-test",
    };

    let llmCalled = 0;
    const emptyResult = await translateScreenshot(
      creds,
      { pngBytes: new Uint8Array([1, 2, 3]), targetLanguage: "zh-CN" },
      {
        ocrFn: async () => [],
        generateTextFn: (async () => {
          llmCalled += 1;
          return { text: "" };
        }) as never,
      },
    );
    expect(emptyResult.blocks).toEqual([]);
    expect(llmCalled).toBe(0);

    const ocrResult = await translateScreenshot(
      creds,
      { pngBytes: new Uint8Array([1, 2, 3]), targetLanguage: "zh-CN" },
      {
        ocrFn: async () => [
          {
            text: "Hello world",
            confidence: 0.99,
            bbox: { x: 0.1, y: 0.1, width: 0.3, height: 0.04 },
          },
        ],
        generateTextFn: (async () => ({
          text: '{"translations":[{"id":0,"text":"你好世界"}]}',
        })) as never,
      },
    );
    expect(ocrResult.engine).toBe("vision-ocr");
    expect(ocrResult.blocks).toHaveLength(1);
    expect(ocrResult.blocks[0]?.translatedText).toBe("你好世界");
  });

  it("falls back to vision-llm when OCR fails", async () => {
    const creds = {
      provider: "openai" as const,
      model: "gpt-4o-mini",
      baseURL: "https://api.openai.com/v1",
      apiKey: "sk-test",
    };

    let sawImagePart = false;
    const result = await translateScreenshot(
      creds,
      { pngBytes: new Uint8Array([137, 80, 78, 71]), targetLanguage: "zh-CN" },
      {
        ocrFn: async () => {
          throw new Error("Vision unavailable");
        },
        generateTextFn: (async (args: {
          messages?: Array<{ content?: Array<{ type: string; mediaType?: string }> }>;
        }) => {
          const content = args.messages?.[0]?.content ?? [];
          sawImagePart = content.some(
            (part) => part.type === "image" && part.mediaType === "image/png",
          );
          return {
            text: '{"blocks":[{"text":"Settings","translated":"设置","bbox":[50,100,250,150]}]}',
          };
        }) as never,
      },
    );

    expect(sawImagePart).toBe(true);
    expect(result.engine).toBe("vision-llm");
    expect(result.blocks[0]?.originalText).toBe("Settings");
    expect(result.blocks[0]?.translatedText).toBe("设置");
    expect(result.blocks[0]?.bbox.x).toBeCloseTo(0.05, 6);
    expect(result.blocks[0]?.bbox.y).toBeCloseTo(0.1, 6);
    expect(result.blocks[0]?.bbox.width).toBeCloseTo(0.2, 6);
    expect(result.blocks[0]?.bbox.height).toBeCloseTo(0.05, 6);
  });
});
