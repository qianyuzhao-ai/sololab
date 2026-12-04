import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { NotesAISecrets } from "../src/main/notes-ai-keychain.ts";
import { VoiceJobs } from "../src/main/voice-service.ts";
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

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`,
          ),
        );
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
