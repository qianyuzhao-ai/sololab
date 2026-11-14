import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { describe, expect, it } from "vitest";
import { streamNotesAI } from "../src/main/notes-ai-stream.ts";

const request = {
  messages: [
    {
      id: "u",
      role: "user",
      parts: [{ type: "text", text: "润色选中的内容" }],
      metadata: {
        documentState: {
          selection: true,
          selectedBlocks: [{ id: "selected$", content: "原文" }],
          blocks: [{ id: "context$", content: "上下文" }],
        },
      },
    },
  ],
  toolDefinitions: {
    applyDocumentOperations: {
      inputSchema: { type: "object", properties: { operations: { type: "array" } } },
      outputSchema: { type: "object" },
    },
  },
};

describe("笔记 AI 模型流", () => {
  it("使用官方上下文转换，要求工具调用并转发编辑操作", async () => {
    const model = new MockLanguageModelV3({
      doStream: {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            {
              type: "tool-call",
              toolCallId: "edit",
              toolName: "applyDocumentOperations",
              input: '{"operations":[]}',
            },
          ],
        }),
      },
    });
    const stream = await streamNotesAI(model, request, new AbortController().signal);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const call = model.doStreamCalls[0];
    expect(call?.toolChoice).toEqual({ type: "required" });
    expect(JSON.stringify(call?.prompt)).toContain("selected$");
    expect(JSON.stringify(call?.prompt)).toContain("context$");
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: "tool-input-available",
        toolName: "applyDocumentOperations",
        input: { operations: [] },
      }),
    );
  });

  it("不向界面回传包含密钥或正文的 Provider 原始错误", async () => {
    const model = new MockLanguageModelV3({
      doStream: async () => {
        throw new Error("secret-key confidential-note");
      },
    });
    const stream = await streamNotesAI(model, request, new AbortController().signal);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    expect(JSON.stringify(chunks)).not.toContain("secret-key");
    expect(chunks).toContainEqual({
      type: "error",
      errorText: "模型请求失败，请检查连接配置和额度",
    });
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it("无编辑工具或已经取消时，不调用模型", async () => {
    const model = new MockLanguageModelV3();
    await expect(
      streamNotesAI(model, { ...request, toolDefinitions: {} }, new AbortController().signal),
    ).rejects.toThrow("缺少");
    await expect(streamNotesAI(model, request, AbortSignal.abort())).rejects.toThrow();
    expect(model.doStreamCalls).toHaveLength(0);
  });
});
