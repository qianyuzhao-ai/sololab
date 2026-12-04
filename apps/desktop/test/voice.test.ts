import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { NotesAISecrets } from "../src/main/notes-ai-keychain.ts";
import {
  dashScopeWsInferenceUrl,
  dashScopeWsRealtimeUrl,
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
import {
  VoiceStreams,
  type VoiceWebSocket,
  type VoiceWebSocketEvent,
} from "../src/main/voice-stream.ts";
import {
  isStreamingAsrModel,
  resolveVoiceAsrProtocol,
  type VoiceEvent,
  type VoiceStreamEvent,
} from "../src/shared/voice.ts";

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

class MockVoiceWebSocket implements VoiceWebSocket {
  readyState = 0;
  readonly sent: Array<string | Uint8Array> = [];
  closedWith?: { code?: number; reason?: string };
  private readonly listeners = new Map<
    "open" | "message" | "error" | "close",
    Array<(event: VoiceWebSocketEvent) => void>
  >();

  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closedWith = { code, reason };
  }

  addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: VoiceWebSocketEvent) => void,
  ): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emitOpen(): void {
    this.readyState = 1;
    for (const listener of this.listeners.get("open") ?? []) listener({});
  }

  emitJson(payload: unknown): void {
    const raw = JSON.stringify(payload);
    for (const listener of this.listeners.get("message") ?? []) {
      listener({ data: raw });
    }
  }
}

describe("VoiceStreams & streaming protocols", () => {
  it("resolves ASR protocols and WebSocket URLs accurately", () => {
    expect(resolveVoiceAsrProtocol("qwen3-asr-flash")).toBe("openai-http-compatible");
    expect(resolveVoiceAsrProtocol("qwen-audio-3.1-asr-flash")).toBe("dashscope-http-native");
    expect(resolveVoiceAsrProtocol("qwen-audio-3.1-asr-flash-streaming")).toBe(
      "dashscope-ws-inference",
    );
    expect(resolveVoiceAsrProtocol("qwen-audio-3.1-asr-flash-message")).toBe(
      "dashscope-ws-inference",
    );
    expect(resolveVoiceAsrProtocol("qwen3-asr-flash-realtime")).toBe("dashscope-ws-realtime");

    expect(isStreamingAsrModel("qwen3-asr-flash")).toBe(false);
    expect(isStreamingAsrModel("qwen-audio-3.1-asr-flash")).toBe(false);
    expect(isStreamingAsrModel("qwen-audio-3.1-asr-flash-streaming")).toBe(true);
    expect(isStreamingAsrModel("qwen-audio-3.1-asr-flash-message")).toBe(true);
    expect(isStreamingAsrModel("qwen3-asr-flash-realtime")).toBe(true);

    expect(dashScopeWsInferenceUrl("https://dashscope.aliyuncs.com/compatible-mode/v1")).toBe(
      "wss://dashscope.aliyuncs.com/api-ws/v1/inference",
    );
    expect(
      dashScopeWsRealtimeUrl(
        "https://ws-demo.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
        "qwen3-asr-flash-realtime",
      ),
    ).toBe(
      "wss://ws-demo.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime",
    );
  });

  it("handles inference WS streaming, pre-start audio buffering, heartbeat, per-sentence polish, and finish", async () => {
    let createdUrl = "";
    let createdHeaders: Record<string, string> = {};
    let socket: MockVoiceWebSocket | undefined;
    const events: VoiceStreamEvent[] = [];

    const mockFetch: typeof fetch = async () => sseResponse(["整理后一句"]);

    const streams = new VoiceStreams(
      async () => ({
        baseURL: "https://ws-demo.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
        asrModel: "qwen-audio-3.1-asr-flash-streaming",
        polishEnabled: true,
        polishModel: "qwen-flash",
        apiKey: "sk-ws-123",
      }),
      mockFetch,
      (url, headers) => {
        createdUrl = url;
        createdHeaders = headers;
        socket = new MockVoiceWebSocket();
        return socket;
      },
    );

    const donePromise = new Promise<void>((resolve) => {
      void streams.start("s-1", (event) => {
        events.push(event);
        if (event.type === "session-done" || event.type === "error") resolve();
      });
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(createdUrl).toBe("wss://ws-demo.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference");
    expect(createdHeaders.Authorization).toBe("Bearer sk-ws-123");
    expect(socket).toBeDefined();

    // task-started 前推入的帧应缓冲，不提前发出
    const bufferedFrame = new Uint8Array([1, 2, 3, 4]);
    streams.pushAudio("s-1", bufferedFrame);
    expect(socket?.sent).toHaveLength(0);

    socket?.emitOpen();
    expect(socket?.sent).toHaveLength(1);
    const runTask = JSON.parse(String(socket?.sent[0])) as {
      header: { action: string; task_id: string };
      payload: { model: string; parameters: Record<string, unknown> };
    };
    expect(runTask.header.action).toBe("run-task");
    expect(runTask.payload.model).toBe("qwen-audio-3.1-asr-flash-streaming");
    expect(runTask.payload.parameters).toMatchObject({
      format: "pcm",
      sample_rate: 16000,
      heartbeat: true,
      max_sentence_silence: 800,
    });

    socket?.emitJson({ header: { event: "task-started" } });
    // task-started 后应把缓冲帧立即发出
    expect(socket?.sent).toHaveLength(2);
    expect(socket?.sent[1]).toEqual(bufferedFrame);

    // 忽略心跳包
    socket?.emitJson({
      header: { event: "result-generated" },
      payload: { output: { heartbeat: true, sentence: { sentence_id: 0, text: "" } } },
    });

    // 中间结果 -> segment-update
    socket?.emitJson({
      header: { event: "result-generated" },
      payload: {
        output: {
          sentence: { sentence_id: 1, text: "嗯那个帮我", sentence_end: false },
        },
      },
    });
    // 句子结束 -> segment-committed + 单句润色 -> segment-polished
    socket?.emitJson({
      header: { event: "result-generated" },
      payload: {
        output: {
          sentence: { sentence_id: 1, text: "嗯那个帮我改一下", sentence_end: true },
        },
      },
    });

    streams.finish("s-1");
    const finishMsg = JSON.parse(String(socket?.sent.at(-1))) as {
      header: { action: string; task_id: string };
    };
    expect(finishMsg.header.action).toBe("finish-task");
    expect(finishMsg.header.task_id).toBe(runTask.header.task_id);

    socket?.emitJson({ header: { event: "task-finished" } });
    await donePromise;

    expect(events).toEqual([
      { type: "segment-update", segmentId: "1", text: "嗯那个帮我" },
      { type: "segment-update", segmentId: "1", text: "嗯那个帮我改一下" },
      { type: "segment-committed", segmentId: "1", text: "嗯那个帮我改一下" },
      { type: "segment-polished", segmentId: "1", text: "整理后一句" },
      { type: "session-done" },
    ]);
  });

  it("emits error event on inference task-failed", async () => {
    let socket: MockVoiceWebSocket | undefined;
    const events: VoiceStreamEvent[] = [];

    const streams = new VoiceStreams(
      async () => ({
        baseURL: DEFAULT_VOICE_BASE_URL,
        asrModel: "qwen-audio-3.1-asr-flash-message",
        polishEnabled: false,
        polishModel: DEFAULT_VOICE_POLISH_MODEL,
        apiKey: "sk-ws-err",
      }),
      fetch,
      () => {
        socket = new MockVoiceWebSocket();
        return socket;
      },
    );

    const errorPromise = new Promise<void>((resolve) => {
      void streams.start("s-err", (event) => {
        events.push(event);
        if (event.type === "error") resolve();
      });
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    socket?.emitOpen();
    socket?.emitJson({
      header: { event: "task-failed", error_message: "Invalid audio format" },
    });

    await errorPromise;
    expect(events).toEqual([{ type: "error", message: "Invalid audio format" }]);
  });

  it("handles realtime WS protocol (session.update, text+stash, completed polish, session.finish)", async () => {
    let createdUrl = "";
    let socket: MockVoiceWebSocket | undefined;
    const events: VoiceStreamEvent[] = [];

    const mockFetch: typeof fetch = async () => sseResponse(["第二段整理完"]);

    const streams = new VoiceStreams(
      async () => ({
        baseURL: DEFAULT_VOICE_BASE_URL,
        asrModel: "qwen3-asr-flash-realtime",
        polishEnabled: true,
        polishModel: "qwen4-35b-a3b",
        apiKey: "sk-rt-123",
      }),
      mockFetch,
      (url) => {
        createdUrl = url;
        socket = new MockVoiceWebSocket();
        return socket;
      },
    );

    const donePromise = new Promise<void>((resolve) => {
      void streams.start("s-rt", (event) => {
        events.push(event);
        if (event.type === "session-done" || event.type === "error") resolve();
      });
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(createdUrl).toBe(
      "wss://dashscope.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime",
    );

    const pcm = new Uint8Array([10, 0, 20, 0]);
    streams.pushAudio("s-rt", pcm);
    socket?.emitOpen();
    // session.created 不应重复发送 session.update
    socket?.emitJson({ type: "session.created" });

    expect(socket?.sent).toHaveLength(1);
    const updateMsg = JSON.parse(String(socket?.sent[0])) as {
      type: string;
      session: { input_audio_format: string; sample_rate: number };
    };
    expect(updateMsg.type).toBe("session.update");
    expect(updateMsg.session.input_audio_format).toBe("pcm");
    expect(updateMsg.session.sample_rate).toBe(16000);

    socket?.emitJson({ type: "session.updated" });
    expect(socket?.sent).toHaveLength(2);
    const appendMsg = JSON.parse(String(socket?.sent[1])) as { type: string; audio: string };
    expect(appendMsg).toEqual({
      type: "input_audio_buffer.append",
      audio: Buffer.from(pcm).toString("base64"),
    });

    socket?.emitJson({
      type: "conversation.item.input_audio_transcription.text",
      item_id: "item-1",
      text: "你好",
      stash: "世界",
    });
    socket?.emitJson({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "item-1",
      transcript: "你好世界",
    });

    streams.finish("s-rt");
    expect(JSON.parse(String(socket?.sent.at(-1)))).toEqual({ type: "session.finish" });
    socket?.emitJson({ type: "session.finished" });

    await donePromise;
    expect(events).toEqual([
      { type: "segment-update", segmentId: "item-1", text: "你好世界" },
      { type: "segment-committed", segmentId: "item-1", text: "你好世界" },
      { type: "segment-polished", segmentId: "item-1", text: "第二段整理完" },
      { type: "session-done" },
    ]);
  });
});
