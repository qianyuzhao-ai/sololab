import type { VoiceEvent, VoiceTranscribeRequest } from "../shared/voice.ts";
import type { VoiceCredentials } from "./voice-settings.ts";

const POLISH_SYSTEM_PROMPT = [
  "你是语音口述文本整理助手。用户正在用中英混合进行语音输入（常见软件开发、技术讨论与日常笔记场景）。",
  "你的任务：",
  "1. 理解用户口述的真实意思，理顺语序，使其读起来像自然打出来的文字。",
  "2. 去掉口水词、犹豫词与无意义重复（如“嗯、啊、那个、就是、然后、呃、其实吧、怎么说呢”等）。",
  "3. 如果用户口述中途自我纠正（如“不对，应该改成……”），只保留最终想表达的内容。",
  "4. 保留中英混合表达和准确的技术术语、英文单词大小写、数字与标点，不要把英文翻译成中文。",
  "5. 严格忠于原意，不要扩写、不要回答用户的问题、不要添加任何前后缀或解释，只输出整理后的纯文本。",
].join("\n");

const MAX_AUDIO_BASE64_LENGTH = 20 * 1024 * 1024; // ~15 MB raw audio

type FetchFn = typeof fetch;

function chatCompletionsUrl(baseURL: string): string {
  return `${baseURL.replace(/\/+$/, "")}/chat/completions`;
}

async function readApiError(response: Response): Promise<string> {
  const status = `HTTP ${response.status}`;
  try {
    const text = await response.text();
    if (!text.trim()) return `语音服务请求失败（${status}）`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
      const message = parsed.error?.message || parsed.message;
      if (message) return `语音服务错误（${status}）：${message}`;
    } catch {
      // 不是 JSON，直接截断原文
    }
    return `语音服务请求失败（${status}）：${text.slice(0, 200)}`;
  } catch {
    return `语音服务请求失败（${status}）`;
  }
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "text" in item && typeof item.text === "string") {
          return item.text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

/**
 * 解析 OpenAI 兼容 SSE 流，逐块回调 delta 文本，并返回完整拼接结果。
 */
export async function readChatSseStream(
  response: Response,
  onDelta: (delta: string) => void,
  signal: AbortSignal,
): Promise<string> {
  if (!response.body) {
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const text = extractTextContent(json.choices?.[0]?.message?.content);
    if (text) onDelta(text);
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    try {
      const chunk = JSON.parse(payload) as {
        choices?: Array<{
          delta?: { content?: unknown };
          message?: { content?: unknown };
        }>;
      };
      const delta = extractTextContent(
        chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content,
      );
      if (delta) {
        fullText += delta;
        onDelta(delta);
      }
    } catch {
      // 忽略无法解析的 SSE 心跳或注释行
    }
  };

  try {
    while (true) {
      if (signal.aborted) throw new Error("已取消语音识别");
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) processLine(line);
    }
    if (buffer.trim()) processLine(buffer);
    return fullText;
  } finally {
    reader.releaseLock();
  }
}

export async function transcribeWithDashScope(
  credentials: VoiceCredentials,
  request: VoiceTranscribeRequest,
  onDelta: (delta: string) => void,
  signal: AbortSignal,
  fetchImpl: FetchFn = fetch,
): Promise<string> {
  if (!request.audioBase64 || request.audioBase64.length > MAX_AUDIO_BASE64_LENGTH) {
    throw new Error("录音内容为空或超出大小限制");
  }
  const mimeType = request.mimeType?.trim() || "audio/wav";
  const dataUrl = `data:${mimeType};base64,${request.audioBase64}`;

  const response = await fetchImpl(chatCompletionsUrl(credentials.baseURL), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: credentials.asrModel,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "input_audio",
              input_audio: { data: dataUrl },
            },
          ],
        },
      ],
      stream: true,
      asr_options: {
        enable_itn: true,
      },
    }),
    signal,
  });

  if (!response.ok) throw new Error(await readApiError(response));

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    return (await readChatSseStream(response, onDelta, signal)).trim();
  }
  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const text = extractTextContent(json.choices?.[0]?.message?.content).trim();
  if (text) onDelta(text);
  return text;
}

export async function polishTranscript(
  credentials: VoiceCredentials,
  rawText: string,
  signal: AbortSignal,
  fetchImpl: FetchFn = fetch,
): Promise<string> {
  const trimmed = rawText.trim();
  if (!trimmed) return "";

  const response = await fetchImpl(chatCompletionsUrl(credentials.baseURL), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: credentials.polishModel,
      temperature: 0.1,
      messages: [
        { role: "system", content: POLISH_SYSTEM_PROMPT },
        { role: "user", content: trimmed },
      ],
    }),
    signal,
  });

  if (!response.ok) throw new Error(await readApiError(response));

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const polished = extractTextContent(json.choices?.[0]?.message?.content).trim();
  return polished || trimmed;
}

export async function testVoiceConnection(
  credentials: VoiceCredentials,
  fetchImpl: FetchFn = fetch,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetchImpl(chatCompletionsUrl(credentials.baseURL), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: credentials.polishModel,
        max_tokens: 8,
        messages: [{ role: "user", content: "hi" }],
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(await readApiError(response));
  } finally {
    clearTimeout(timer);
  }
}

export class VoiceJobs {
  private readonly jobs = new Map<string, AbortController>();
  private readonly getCredentials: () => Promise<VoiceCredentials>;
  private readonly fetchImpl: FetchFn;

  constructor(getCredentials: () => Promise<VoiceCredentials>, fetchImpl: FetchFn = fetch) {
    this.getCredentials = getCredentials;
    this.fetchImpl = fetchImpl;
  }

  start(id: string, request: VoiceTranscribeRequest, emit: (event: VoiceEvent) => void): void {
    this.cancel(id);
    const controller = new AbortController();
    this.jobs.set(id, controller);

    void this.run(id, request, controller.signal, emit).finally(() => {
      if (this.jobs.get(id) === controller) this.jobs.delete(id);
    });
  }

  cancel(id: string): void {
    const existing = this.jobs.get(id);
    if (!existing) return;
    this.jobs.delete(id);
    existing.abort();
  }

  cancelAll(): void {
    for (const controller of this.jobs.values()) controller.abort();
    this.jobs.clear();
  }

  private async run(
    _id: string,
    request: VoiceTranscribeRequest,
    signal: AbortSignal,
    emit: (event: VoiceEvent) => void,
  ): Promise<void> {
    try {
      const credentials = await this.getCredentials();
      const rawText = await transcribeWithDashScope(
        credentials,
        request,
        (delta) => {
          if (!signal.aborted) emit({ type: "asr-delta", text: delta });
        },
        signal,
        this.fetchImpl,
      );
      if (signal.aborted) return;

      emit({ type: "asr-done", text: rawText });

      if (!rawText) {
        emit({ type: "polished", text: "" });
        return;
      }

      if (!credentials.polishEnabled) {
        emit({ type: "polished", text: rawText });
        return;
      }

      try {
        const polished = await polishTranscript(credentials, rawText, signal, this.fetchImpl);
        if (!signal.aborted) emit({ type: "polished", text: polished });
      } catch {
        // 润色失败时兜底保留原始转写结果，避免丢失用户说的内容。
        if (!signal.aborted) emit({ type: "polished", text: rawText });
      }
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : "语音识别失败，请重试";
      emit({ type: "error", message });
    }
  }
}
