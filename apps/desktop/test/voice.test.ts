import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { NotesAISecrets } from "../src/main/notes-ai-keychain.ts";
import {
  polishTranscript,
  testVoiceConnection,
  transcribeWithDashScope,
  VoiceJobs,
} from "../src/main/voice-service.ts";
import {
  DEFAULT_VOICE_ASR_MODEL,
  DEFAULT_VOICE_BASE_URL,
  DEFAULT_VOICE_POLISH_MODEL,
  VoiceSettingsStore,
} from "../src/main/voice-settings.ts";
import type { VoiceEvent } from "../src/shared/voice.ts";

class MemorySecrets implements NotesAISecrets {
  private readonly map = new Map<string, string>();
  async read(account: string): Promise<string | undefined> {
    return this.map.get(account);
  }
  async write(account: string, value: string): Promise<void> {
    this.map.set(account, value);
  }
}

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("VoiceSettingsStore", () => {
  it("loads defaults before saving and persists key per baseURL", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-voice-"));
    tempDirs.push(dir);
    const store = new VoiceSettingsStore(join(dir, "voice.json"), new MemorySecrets());

    const initial = await store.load();
    expect(initial).toEqual({
      baseURL: DEFAULT_VOICE_BASE_URL,
      asrModel: DEFAULT_VOICE_ASR_MODEL,
      polishEnabled: true,
      polishModel: DEFAULT_VOICE_POLISH_MODEL,
      hasKey: false,
    });

    await expect(store.credentials()).rejects.toThrow("DashScope API Key");

    const saved = await store.save({
      baseURL: `${DEFAULT_VOICE_BASE_URL}/`,
      asrModel: "qwen3-asr-flash",
      polishEnabled: true,
      polishModel: "qwen-flash",
      apiKey: "sk-test-123",
    });
    expect(saved.baseURL).toBe(DEFAULT_VOICE_BASE_URL);
    expect(saved.hasKey).toBe(true);

    const creds = await store.credentials();
    expect(creds.apiKey).toBe("sk-test-123");

    // 更换地域地址后不沿用旧地址的密钥
    await expect(
      store.save({
        baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
        asrModel: "qwen3-asr-flash",
        polishEnabled: true,
        polishModel: "qwen-flash",
      }),
    ).rejects.toThrow("DashScope API Key");
  });
});

function sseResponse(
  chunks: Array<string | { content?: string; reasoning_content?: string }>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        const delta = typeof chunk === "string" ? { content: chunk } : chunk;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("VoiceJobs", () => {
  it("streams asr-delta then emits asr-done and polished text", async () => {
    let callCount = 0;
    const mockFetch: typeof fetch = async (_url, init) => {
      callCount++;
      const body = JSON.parse(String(init?.body)) as { model: string };
      if (callCount === 1) {
        expect(body.model).toBe("qwen3-asr-flash");
        return sseResponse(["嗯那个帮我把 ", "voice input ", "加上"]);
      }
      expect(body.model).toBe("qwen-flash");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "帮我把 voice input 加上。" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const jobs = new VoiceJobs(
      async () => ({
        baseURL: DEFAULT_VOICE_BASE_URL,
        asrModel: "qwen3-asr-flash",
        polishEnabled: true,
        polishModel: "qwen-flash",
        apiKey: "sk-test",
      }),
      mockFetch,
    );

    const events: VoiceEvent[] = [];
    await new Promise<void>((resolve) => {
      jobs.start("job-1", { audioBase64: "AAAA", mimeType: "audio/wav" }, (event) => {
        events.push(event);
        if (event.type === "polished" || event.type === "error") resolve();
      });
    });

    expect(events).toEqual([
      { type: "asr-delta", text: "嗯那个帮我把 " },
      { type: "asr-delta", text: "voice input " },
      { type: "asr-delta", text: "加上" },
      { type: "asr-done", text: "嗯那个帮我把 voice input 加上" },
      { type: "polished", text: "帮我把 voice input 加上。" },
    ]);
  });

  it("falls back to raw transcript when polish request fails", async () => {
    let callCount = 0;
    const mockFetch: typeof fetch = async () => {
      callCount++;
      if (callCount === 1) {
        return sseResponse(["测试一下"]);
      }
      return new Response("upstream error", { status: 500 });
    };

    const jobs = new VoiceJobs(
      async () => ({
        baseURL: DEFAULT_VOICE_BASE_URL,
        asrModel: "qwen3-asr-flash",
        polishEnabled: true,
        polishModel: "qwen-flash",
        apiKey: "sk-test",
      }),
      mockFetch,
    );

    const events: VoiceEvent[] = [];
    await new Promise<void>((resolve) => {
      jobs.start("job-2", { audioBase64: "AAAA" }, (event) => {
        events.push(event);
        if (event.type === "polished" || event.type === "error") resolve();
      });
    });

    expect(events.at(-1)).toEqual({ type: "polished", text: "测试一下" });
  });
});

describe("DashScope protocol compatibility", () => {
  it("routes qwen-audio-3.1-asr-flash to DashScope native multimodal API and parses response variants", async () => {
    const scenarios = [
      {
        baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
        expectedUrl:
          "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
        payload: {
          output: { sentence: { text: "第一句识别结果" } },
        },
        expectedText: "第一句识别结果",
      },
      {
        baseURL: "https://ws-demo.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
        expectedUrl:
          "https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
        payload: {
          output: { text: "第二句识别结果" },
        },
        expectedText: "第二句识别结果",
      },
      {
        baseURL: "https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1",
        expectedUrl:
          "https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
        payload: {
          output: {
            choices: [{ message: { content: [{ text: "第三句识别结果" }] } }],
          },
        },
        expectedText: "第三句识别结果",
      },
    ];

    for (const scenario of scenarios) {
      let seenUrl = "";
      let seenHeaders: Headers | undefined;
      let seenBody: Record<string, unknown> | undefined;
      const deltas: string[] = [];

      const mockFetch: typeof fetch = async (url, init) => {
        seenUrl = String(url);
        seenHeaders = new Headers(init?.headers);
        seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify(scenario.payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      };

      const result = await transcribeWithDashScope(
        {
          baseURL: scenario.baseURL,
          asrModel: "qwen-audio-3.1-asr-flash",
          polishEnabled: true,
          polishModel: "qwen4-35b-a3b",
          apiKey: "sk-test",
        },
        { audioBase64: "AAAA", mimeType: "audio/wav" },
        (delta) => deltas.push(delta),
        new AbortController().signal,
        mockFetch,
      );

      expect(seenUrl).toBe(scenario.expectedUrl);
      expect(seenHeaders?.get("x-dashscope-sse")).toBe("disable");
      expect(seenBody).toEqual({
        model: "qwen-audio-3.1-asr-flash",
        input: {
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "input_audio",
                  input_audio: { data: "data:audio/wav;base64,AAAA" },
                },
              ],
            },
          ],
        },
        parameters: {
          format: "wav",
          sample_rate: 16000,
        },
      });
      expect("stream" in (seenBody ?? {})).toBe(false);
      expect("asr_options" in (seenBody ?? {})).toBe(false);
      expect(result).toBe(scenario.expectedText);
      expect(deltas).toEqual([scenario.expectedText]);
    }
  });

  it("sends stream=true and enable_thinking=false for qwen4-35b-a3b and ignores reasoning_content", async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch: typeof fetch = async (url, init) => {
      requests.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return sseResponse([
        { reasoning_content: "先思考一下用户表达" },
        { content: "整理后的" },
        { content: "句子。" },
      ]);
    };

    const creds = {
      baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      asrModel: "qwen-audio-3.1-asr-flash",
      polishEnabled: true,
      polishModel: "qwen4-35b-a3b",
      apiKey: "sk-test",
    };

    const polished = await polishTranscript(
      creds,
      "嗯那个整理一下句子",
      new AbortController().signal,
      mockFetch,
    );
    await testVoiceConnection(creds, mockFetch);

    expect(polished).toBe("整理后的句子。");
    expect(requests).toHaveLength(2);
    for (const req of requests) {
      expect(req.url).toBe("https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions");
      expect(req.body.model).toBe("qwen4-35b-a3b");
      expect(req.body.stream).toBe(true);
      expect(req.body.enable_thinking).toBe(false);
    }
  });

  it("retries without enable_thinking when model rejects the parameter", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: "InvalidParameter.NotSupportEnableThinking",
              message: "The model qwen3-custom does not support enable_thinking.",
            },
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      return sseResponse(["重试成功"]);
    };

    const result = await polishTranscript(
      {
        baseURL: DEFAULT_VOICE_BASE_URL,
        asrModel: DEFAULT_VOICE_ASR_MODEL,
        polishEnabled: true,
        polishModel: "qwen3-custom",
        apiKey: "sk-test",
      },
      "测试重试",
      new AbortController().signal,
      mockFetch,
    );

    expect(result).toBe("重试成功");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]?.enable_thinking).toBe(false);
    expect(bodies[0]?.stream).toBe(true);
    expect("enable_thinking" in (bodies[1] ?? {})).toBe(false);
    expect(bodies[1]?.stream).toBe(true);
  });

  it("does not send enable_thinking for non-hybrid models like qwen-turbo", async () => {
    let seenBody: Record<string, unknown> | undefined;
    const mockFetch: typeof fetch = async (_url, init) => {
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return sseResponse(["正常返回"]);
    };

    const result = await polishTranscript(
      {
        baseURL: DEFAULT_VOICE_BASE_URL,
        asrModel: DEFAULT_VOICE_ASR_MODEL,
        polishEnabled: true,
        polishModel: "qwen-turbo",
        apiKey: "sk-test",
      },
      "测试一下",
      new AbortController().signal,
      mockFetch,
    );

    expect(result).toBe("正常返回");
    expect(seenBody?.stream).toBe(true);
    expect("enable_thinking" in (seenBody ?? {})).toBe(false);
  });
});
