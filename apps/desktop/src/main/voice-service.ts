import {
  resolveVoiceAsrProtocol,
  type VoiceEvent,
  type VoiceTranscribeRequest,
} from "../shared/voice.ts";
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
const DASHSCOPE_HOST_RE =
  /(?:^|\.)(?:dashscope(?:-intl)?|maas)\.aliyuncs\.com$|(?:^|\.)maas\.qianwenaiapi\.com$/i;
const DASHSCOPE_MULTIMODAL_PATH = "/api/v1/services/aigc/multimodal-generation/generation";
const DASHSCOPE_SAMPLE_RATE = 16_000;

const MIME_TO_AUDIO_FORMAT: Record<string, string> = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "opus",
  "audio/opus": "opus",
  "audio/aac": "aac",
  "audio/pcm": "pcm",
  "audio/l16": "pcm",
  "audio/amr": "amr",
};

type FetchFn = typeof fetch;

function chatCompletionsUrl(baseURL: string): string {
  const trimmed = baseURL.replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) return trimmed;

  // 用户如果填了原生 /api/v1，百炼域名下自动切到兼容模式，免得文本整理接口 404/400。
  if (trimmed.endsWith("/api/v1")) {
    try {
      const host = new URL(trimmed).hostname;
      if (DASHSCOPE_HOST_RE.test(host)) {
        return `${trimmed.slice(0, -"/api/v1".length)}/compatible-mode/v1/chat/completions`;
      }
    } catch {
      // 地址解析失败时保持默认拼接逻辑
    }
  }
  return `${trimmed}/chat/completions`;
}

function dashScopeRootUrl(baseURL: string): string {
  return baseURL
    .replace(/\/+$/, "")
    .replace(
      /(?:\/compatible-mode\/v1(?:\/chat\/completions)?|\/api\/v1(?:\/services\/aigc\/multimodal-generation\/generation)?)$/i,
      "",
    );
}

function dashScopeWsRootUrl(baseURL: string): string {
  return dashScopeRootUrl(baseURL)
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://");
}

function dashScopeMultimodalUrl(baseURL: string): string {
  const trimmed = baseURL.replace(/\/+$/, "");
  if (trimmed.endsWith(DASHSCOPE_MULTIMODAL_PATH)) return trimmed;
  return `${dashScopeRootUrl(trimmed)}${DASHSCOPE_MULTIMODAL_PATH}`;
}

export function dashScopeWsInferenceUrl(baseURL: string): string {
  return `${dashScopeWsRootUrl(baseURL)}/api-ws/v1/inference`;
}

export function dashScopeWsRealtimeUrl(baseURL: string, model: string): string {
  return `${dashScopeWsRootUrl(baseURL)}/api-ws/v1/realtime?model=${encodeURIComponent(model)}`;
}

function audioFormatFromMime(mimeType: string): string {
  const clean = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return MIME_TO_AUDIO_FORMAT[clean] ?? "wav";
}

/**
 * Qwen3 / Qwen3.5 / Qwen4 等混合思考模型默认会开思考过程，非流式或去口水词场景需要主动关掉。
 */
function shouldDisableThinking(model: string): boolean {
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

function formatApiError(statusCode: number, text: string): string {
  const status = `HTTP ${statusCode}`;
  if (!text.trim()) return `语音服务请求失败（${status}）`;
  try {
    const parsed = JSON.parse(text) as {
      error?: { code?: string; message?: string };
      code?: string;
      message?: string;
    };
    const code = parsed.error?.code || parsed.code;
    const message = parsed.error?.message || parsed.message;
    if (message) {
      return code
        ? `语音服务错误（${status} / ${code}）：${message}`
        : `语音服务错误（${status}）：${message}`;
    }
  } catch {
    // 不是 JSON，直接截断原文
  }
  return `语音服务请求失败（${status}）：${text.slice(0, 200)}`;
}

async function readApiError(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return formatApiError(response.status, text);
  } catch {
    return `语音服务请求失败（HTTP ${response.status}）`;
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

function extractDashScopeAsrText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const root = payload as {
    output?: {
      text?: unknown;
      sentences?: Array<{ text?: unknown }>;
      sentence?: { text?: unknown };
      choices?: Array<{ message?: { content?: unknown }; delta?: { content?: unknown } }>;
    };
    choices?: Array<{ message?: { content?: unknown }; delta?: { content?: unknown } }>;
  };

  const output = root.output;
  if (output) {
    if (typeof output.text === "string" && output.text) return output.text;
    if (Array.isArray(output.sentences)) {
      const joined = output.sentences
        .map((item) => (typeof item?.text === "string" ? item.text : ""))
        .join("");
      if (joined) return joined;
    }
    if (typeof output.sentence?.text === "string" && output.sentence.text) {
      return output.sentence.text;
    }
    const outputChoice = output.choices?.[0];
    if (outputChoice) {
      const text = extractTextContent(outputChoice.message?.content ?? outputChoice.delta?.content);
      if (text) return text;
    }
  }

  const rootChoice = root.choices?.[0];
  if (rootChoice) {
    return extractTextContent(rootChoice.message?.content ?? rootChoice.delta?.content);
  }
  return "";
}

function throwIfStreamError(chunk: {
  error?: { code?: string; message?: string };
  code?: string;
  message?: string;
  output?: unknown;
  choices?: unknown[];
}): void {
  if (chunk.error?.message) {
    const label = chunk.error.code ? `（${chunk.error.code}）` : "";
    throw new Error(`语音服务错误${label}：${chunk.error.message}`);
  }
  if (chunk.code && chunk.message && !chunk.output && !chunk.choices?.length) {
    throw new Error(`语音服务错误（${chunk.code}）：${chunk.message}`);
  }
}

async function readSseEvents(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onPayload: (payload: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    onPayload(payload);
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
  } finally {
    reader.releaseLock();
  }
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
      error?: { code?: string; message?: string };
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    throwIfStreamError(json);
    const text = extractTextContent(json.choices?.[0]?.message?.content);
    if (text) onDelta(text);
    return text;
  }

  let fullText = "";
  await readSseEvents(response.body, signal, (payload) => {
    let chunk: {
      error?: { code?: string; message?: string };
      code?: string;
      message?: string;
      choices?: Array<{
        delta?: { content?: unknown };
        message?: { content?: unknown };
      }>;
    };
    try {
      chunk = JSON.parse(payload);
    } catch {
      // 忽略无法解析的 SSE 心跳或注释行
      return;
    }
    throwIfStreamError(chunk);
    const delta = extractTextContent(
      chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content,
    );
    if (delta) {
      fullText += delta;
      onDelta(delta);
    }
  });
  return fullText;
}

async function readDashScopeSseStream(
  response: Response,
  onDelta: (delta: string) => void,
  signal: AbortSignal,
): Promise<string> {
  if (!response.body) {
    const json = (await response.json()) as {
      error?: { code?: string; message?: string };
      code?: string;
      message?: string;
      output?: unknown;
    };
    throwIfStreamError(json);
    const text = extractDashScopeAsrText(json).trim();
    if (text) onDelta(text);
    return text;
  }

  let accumulated = "";
  await readSseEvents(response.body, signal, (payload) => {
    let chunk: {
      error?: { code?: string; message?: string };
      code?: string;
      message?: string;
      output?: unknown;
      choices?: unknown[];
    };
    try {
      chunk = JSON.parse(payload);
    } catch {
      return;
    }
    throwIfStreamError(chunk);
    const piece = extractDashScopeAsrText(chunk);
    if (!piece) return;

    // DashScope SSE 默认可能回传累计全量文本，这里兼容全量覆盖和增量片段两种形式。
    if (piece.startsWith(accumulated)) {
      const delta = piece.slice(accumulated.length);
      accumulated = piece;
      if (delta) onDelta(delta);
    } else if (!accumulated.endsWith(piece)) {
      accumulated += piece;
      onDelta(piece);
    }
  });
  return accumulated.trim();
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

  if (resolveVoiceAsrProtocol(credentials.asrModel) === "dashscope-http-native") {
    const response = await fetchImpl(dashScopeMultimodalUrl(credentials.baseURL), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.apiKey}`,
        "Content-Type": "application/json",
        "X-DashScope-SSE": "disable",
      },
      body: JSON.stringify({
        model: credentials.asrModel,
        input: {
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
        },
        parameters: {
          format: audioFormatFromMime(mimeType),
          sample_rate: DASHSCOPE_SAMPLE_RATE,
        },
      }),
      signal,
    });

    if (!response.ok) throw new Error(await readApiError(response));

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
      return readDashScopeSseStream(response, onDelta, signal);
    }

    const json = (await response.json()) as {
      error?: { code?: string; message?: string };
      code?: string;
      message?: string;
      output?: unknown;
    };
    throwIfStreamError(json);
    const text = extractDashScopeAsrText(json).trim();
    if (text) onDelta(text);
    return text;
  }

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
    error?: { code?: string; message?: string };
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  throwIfStreamError(json);
  const text = extractTextContent(json.choices?.[0]?.message?.content).trim();
  if (text) onDelta(text);
  return text;
}

type ChatMessage = { role: "system" | "user"; content: string };

/**
 * 统一发送口述整理和测试连接的对话请求：始终开流式，兼容仅支持流式的开源模型，并在需要时关掉深度思考。
 */
async function requestPolishChat(
  credentials: VoiceCredentials,
  messages: ChatMessage[],
  extraParams: Record<string, unknown>,
  signal: AbortSignal,
  fetchImpl: FetchFn,
): Promise<string> {
  const disableThinking = shouldDisableThinking(credentials.polishModel);
  const send = (withThinkingToggle: boolean) =>
    fetchImpl(chatCompletionsUrl(credentials.baseURL), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: credentials.polishModel,
        messages,
        stream: true,
        ...extraParams,
        ...(withThinkingToggle ? { enable_thinking: false } : {}),
      }),
      signal,
    });

  let response = await send(disableThinking);
  if (!response.ok) {
    const rawText = await response.text().catch(() => "");
    // 部分非混合思考模型会拒绝 enable_thinking 字段，收到 400 不支持时去掉该字段重试一次。
    if (disableThinking && isEnableThinkingUnsupportedError(response.status, rawText)) {
      response = await send(false);
      if (!response.ok) throw new Error(await readApiError(response));
    } else {
      throw new Error(formatApiError(response.status, rawText));
    }
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    return readChatSseStream(response, () => {}, signal);
  }
  const json = (await response.json()) as {
    error?: { code?: string; message?: string };
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  throwIfStreamError(json);
  return extractTextContent(json.choices?.[0]?.message?.content);
}

export async function polishTranscript(
  credentials: VoiceCredentials,
  rawText: string,
  signal: AbortSignal,
  fetchImpl: FetchFn = fetch,
): Promise<string> {
  const trimmed = rawText.trim();
  if (!trimmed) return "";

  const polished = await requestPolishChat(
    credentials,
    [
      { role: "system", content: POLISH_SYSTEM_PROMPT },
      { role: "user", content: trimmed },
    ],
    { temperature: 0.1 },
    signal,
    fetchImpl,
  );
  return polished.trim() || trimmed;
}

export async function testVoiceConnection(
  credentials: VoiceCredentials,
  fetchImpl: FetchFn = fetch,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    await requestPolishChat(
      credentials,
      [{ role: "user", content: "hi" }],
      { max_tokens: 16 },
      controller.signal,
      fetchImpl,
    );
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
