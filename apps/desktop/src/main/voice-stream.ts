import { randomUUID } from "node:crypto";
import {
  VOICE_BUILTIN_MODELS,
  type VoiceAsrProtocol,
  type VoiceStreamEvent,
} from "../shared/voice.ts";
import { mt } from "./i18n/index.ts";
import {
  dashScopeWsInferenceUrl,
  dashScopeWsRealtimeUrl,
  polishTranscript,
  testVoicePolishConnection,
  type VoiceCredentials,
} from "./voice-service.ts";

const SAMPLE_RATE = 16_000;
const MAX_PENDING_FRAMES = 64;
const FINISH_TIMEOUT_MS = 8_000;
const PROBE_TIMEOUT_MS = 10_000;
const MAX_PREV_CONTEXT_SEGMENTS = 2;
const WS_OPEN = 1;

export type VoiceWebSocketEvent = {
  data?: unknown;
  message?: string;
  reason?: string;
  code?: number;
};

export interface VoiceWebSocket {
  readonly readyState: number;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: VoiceWebSocketEvent) => void,
  ): void;
}

export type CreateWebSocketFn = (url: string, headers: Record<string, string>) => VoiceWebSocket;

const defaultCreateWebSocket: CreateWebSocketFn = (url, headers) =>
  new WebSocket(url, { headers }) as unknown as VoiceWebSocket;

type InferenceMessage = {
  header?: {
    event?: string;
    error_message?: string;
    message?: string;
  };
  payload?: {
    message?: string;
    output?: {
      heartbeat?: boolean;
      sentence?: {
        sentence_id?: string | number;
        text?: string;
        sentence_end?: boolean;
        end_time?: number | null;
      };
    };
  };
};

type RealtimeMessage = {
  type?: string;
  item_id?: string;
  text?: string;
  stash?: string;
  delta?: string;
  transcript?: string;
  message?: string;
  error?: { message?: string };
};

function buildInferenceRunTaskPayload(taskId: string, model: string) {
  return {
    header: {
      action: "run-task",
      task_id: taskId,
      streaming: "duplex",
    },
    payload: {
      task_group: "audio",
      task: "asr",
      function: "recognition",
      model,
      parameters: {
        format: "pcm",
        sample_rate: SAMPLE_RATE,
        // 关掉语义断句后 max_sentence_silence 才生效；保留口水词交给第二阶段轻量文本模型统一清理。
        semantic_punctuation_enabled: false,
        max_sentence_silence: 800,
        disfluency_removal_enabled: false,
        language_hints: ["zh", "en"],
        heartbeat: true,
      },
      input: {},
    },
  };
}

function buildRealtimeSessionUpdatePayload() {
  return {
    type: "session.update",
    session: {
      modalities: ["text"],
      input_audio_format: "pcm",
      sample_rate: SAMPLE_RATE,
      turn_detection: {
        type: "server_vad",
        threshold: 0.2,
        silence_duration_ms: 800,
      },
    },
  };
}

class VoiceStreamSession {
  readonly id: string;
  private readonly credentials: VoiceCredentials;
  private readonly protocol: VoiceAsrProtocol;
  private readonly emit: (event: VoiceStreamEvent) => void;
  private readonly fetchImpl: typeof fetch;
  private readonly onDispose: () => void;
  private readonly ws: VoiceWebSocket;

  private readonly taskId = randomUUID();
  private readonly abortController = new AbortController();
  private readonly committedSegments = new Set<string>();
  private readonly realtimeTexts = new Map<string, string>();
  private readonly polishTasks = new Set<Promise<void>>();
  /** 按顺序保存已定稿段落（优先放去水词后文本），给后续句子提供只读语境参考。 */
  private readonly segmentContextOrder: string[] = [];
  private readonly segmentContextText = new Map<string, string>();
  private pendingFrames: Uint8Array[] = [];

  private ready = false;
  private finishing = false;
  private completing = false;
  private closed = false;
  private sessionUpdateSent = false;
  private realtimeFallbackId = 0;
  private finishTimer?: ReturnType<typeof setTimeout>;

  constructor(options: {
    id: string;
    credentials: VoiceCredentials;
    protocol: VoiceAsrProtocol;
    emit: (event: VoiceStreamEvent) => void;
    fetchImpl: typeof fetch;
    createWebSocket: CreateWebSocketFn;
    onDispose: () => void;
  }) {
    this.id = options.id;
    this.credentials = options.credentials;
    this.protocol = options.protocol;
    this.emit = options.emit;
    this.fetchImpl = options.fetchImpl;
    this.onDispose = options.onDispose;

    const url =
      this.protocol === "dashscope-ws-inference"
        ? dashScopeWsInferenceUrl(this.credentials.baseURL)
        : dashScopeWsRealtimeUrl(this.credentials.baseURL, this.credentials.asrModel);

    this.ws = options.createWebSocket(url, {
      Authorization: `Bearer ${this.credentials.apiKey}`,
    });
    this.bindSocket();
  }

  pushAudio(pcm16: Uint8Array): void {
    if (this.closed || this.finishing || pcm16.byteLength === 0) return;
    if (!this.ready) {
      if (this.pendingFrames.length >= MAX_PENDING_FRAMES) {
        this.pendingFrames.shift();
      }
      this.pendingFrames.push(pcm16);
      return;
    }
    this.sendAudioFrame(pcm16);
  }

  finish(): void {
    if (this.closed || this.finishing) return;
    this.finishing = true;
    if (this.ready) {
      this.sendFinishCommand();
    }
    this.scheduleFinishTimeout();
  }

  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearFinishTimer();
    this.pendingFrames = [];
    this.abortController.abort();
    this.onDispose();
    this.closeSocket(1000, "cancelled");
  }

  private bindSocket(): void {
    this.ws.addEventListener("open", () => {
      if (this.closed) return;
      if (this.protocol === "dashscope-ws-inference") {
        this.sendJson(buildInferenceRunTaskPayload(this.taskId, this.credentials.asrModel));
      } else {
        this.ensureRealtimeSessionUpdate();
      }
    });

    this.ws.addEventListener("message", (event) => {
      if (this.closed) return;
      const raw = decodeSocketMessage(event.data);
      if (!raw) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }
      if (this.protocol === "dashscope-ws-inference") {
        this.handleInferenceMessage(parsed as InferenceMessage);
      } else {
        this.handleRealtimeMessage(parsed as RealtimeMessage);
      }
    });

    this.ws.addEventListener("error", (event) => {
      if (this.closed) return;
      this.fail(event.message || mt("voice.wsError"));
    });

    this.ws.addEventListener("close", (event) => {
      if (this.closed) return;
      if (this.completing || this.finishing) {
        void this.completeSession();
        return;
      }
      this.fail(
        event.reason
          ? mt("voice.wsDisconnectedReason", { reason: event.reason })
          : mt("voice.wsDisconnected"),
      );
    });
  }

  private handleInferenceMessage(msg: InferenceMessage): void {
    const eventName = msg.header?.event;
    if (eventName === "task-started") {
      this.markReady();
      return;
    }
    if (eventName === "result-generated") {
      const output = msg.payload?.output;
      if (!output || output.heartbeat === true || !output.sentence) return;
      const sentence = output.sentence;
      const segmentId = sentence.sentence_id !== undefined ? String(sentence.sentence_id) : "0";
      const text = typeof sentence.text === "string" ? sentence.text : "";
      if (text) {
        this.emit({ type: "segment-update", segmentId, text });
      }
      const isSentenceEnd =
        sentence.sentence_end === true ||
        (sentence.sentence_end === undefined && typeof sentence.end_time === "number");
      if (isSentenceEnd && !this.committedSegments.has(segmentId)) {
        this.committedSegments.add(segmentId);
        this.commitSegment(segmentId, text);
      }
      return;
    }
    if (eventName === "task-finished") {
      void this.completeSession();
      return;
    }
    if (eventName === "task-failed") {
      const reason =
        msg.header?.error_message ||
        msg.header?.message ||
        msg.payload?.message ||
        mt("voice.asrFailed");
      this.fail(reason);
    }
  }

  private handleRealtimeMessage(msg: RealtimeMessage): void {
    switch (msg.type) {
      case "session.created":
        this.ensureRealtimeSessionUpdate();
        break;
      case "session.updated":
        this.markReady();
        break;
      case "conversation.item.input_audio_transcription.text": {
        const segmentId = this.resolveRealtimeSegmentId(msg.item_id);
        const text = `${typeof msg.text === "string" ? msg.text : ""}${typeof msg.stash === "string" ? msg.stash : ""}`;
        this.realtimeTexts.set(segmentId, text);
        if (text) {
          this.emit({ type: "segment-update", segmentId, text });
        }
        break;
      }
      case "conversation.item.input_audio_transcription.delta": {
        const segmentId = this.resolveRealtimeSegmentId(msg.item_id);
        const delta = typeof msg.delta === "string" ? msg.delta : "";
        if (!delta) break;
        const next = `${this.realtimeTexts.get(segmentId) ?? ""}${delta}`;
        this.realtimeTexts.set(segmentId, next);
        this.emit({ type: "segment-update", segmentId, text: next });
        break;
      }
      case "conversation.item.input_audio_transcription.completed": {
        const segmentId = this.resolveRealtimeSegmentId(msg.item_id);
        if (this.committedSegments.has(segmentId)) break;
        this.committedSegments.add(segmentId);
        const rawText =
          typeof msg.transcript === "string"
            ? msg.transcript
            : (this.realtimeTexts.get(segmentId) ?? "");
        this.realtimeFallbackId += 1;
        this.commitSegment(segmentId, rawText);
        break;
      }
      case "session.finished":
        void this.completeSession();
        break;
      case "error": {
        const reason = msg.error?.message || msg.message || mt("voice.asrError");
        this.fail(reason);
        break;
      }
    }
  }

  private resolveRealtimeSegmentId(itemId: string | undefined): string {
    return itemId || `rt-${this.realtimeFallbackId}`;
  }

  private ensureRealtimeSessionUpdate(): void {
    if (this.sessionUpdateSent || this.closed) return;
    this.sessionUpdateSent = true;
    this.sendJson(buildRealtimeSessionUpdatePayload());
  }

  private markReady(): void {
    if (this.ready || this.closed) return;
    this.ready = true;
    const queued = this.pendingFrames;
    this.pendingFrames = [];
    for (const frame of queued) {
      this.sendAudioFrame(frame);
    }
    if (this.finishing) {
      this.sendFinishCommand();
    }
  }

  private sendAudioFrame(frame: Uint8Array): void {
    if (this.closed) return;
    if (this.protocol === "dashscope-ws-inference") {
      this.ws.send(frame);
      return;
    }
    const base64 = Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength).toString("base64");
    this.sendJson({
      type: "input_audio_buffer.append",
      audio: base64,
    });
  }

  private sendFinishCommand(): void {
    if (this.closed) return;
    if (this.protocol === "dashscope-ws-inference") {
      this.sendJson({
        header: {
          action: "finish-task",
          task_id: this.taskId,
          streaming: "duplex",
        },
        payload: { input: {} },
      });
    } else {
      this.sendJson({ type: "session.finish" });
    }
  }

  private snapshotPrevContext(): string | undefined {
    const recentIds = this.segmentContextOrder.slice(-MAX_PREV_CONTEXT_SEGMENTS);
    const parts = recentIds
      .map((id) => this.segmentContextText.get(id)?.trim() ?? "")
      .filter((text) => text.length > 0);
    return parts.length > 0 ? parts.join("") : undefined;
  }

  private commitSegment(segmentId: string, rawText: string): void {
    const trimmed = rawText.trim();
    const prevContext = this.snapshotPrevContext();
    if (trimmed) {
      this.segmentContextOrder.push(segmentId);
      this.segmentContextText.set(segmentId, trimmed);
    }

    this.emit({ type: "segment-committed", segmentId, text: trimmed });
    if (!trimmed || !this.credentials.polishEnabled) {
      this.emit({ type: "segment-polished", segmentId, text: trimmed, rawText: trimmed });
      return;
    }

    const task = (async () => {
      let polished = trimmed;
      try {
        polished = await polishTranscript(
          this.credentials,
          trimmed,
          this.abortController.signal,
          this.fetchImpl,
          prevContext,
        );
      } catch {
        // 单句整理失败或超时时兜底保留原始识别文本，保证口述内容不丢失。
        polished = trimmed;
      }
      if (!this.abortController.signal.aborted && !this.closed) {
        if (polished) {
          this.segmentContextText.set(segmentId, polished);
        }
        this.emit({ type: "segment-polished", segmentId, text: polished, rawText: trimmed });
      }
    })();
    this.polishTasks.add(task);
    void task.finally(() => {
      this.polishTasks.delete(task);
    });
  }

  private scheduleFinishTimeout(): void {
    this.clearFinishTimer();
    this.finishTimer = setTimeout(() => {
      void this.completeSession();
    }, FINISH_TIMEOUT_MS);
  }

  private clearFinishTimer(): void {
    if (this.finishTimer) {
      clearTimeout(this.finishTimer);
      this.finishTimer = undefined;
    }
  }

  private async completeSession(): Promise<void> {
    if (this.closed || this.completing) return;
    this.completing = true;
    this.clearFinishTimer();
    await Promise.allSettled([...this.polishTasks]);
    if (this.closed) return;
    this.closed = true;
    this.onDispose();
    this.emit({ type: "session-done" });
    this.closeSocket(1000, "finished");
  }

  private fail(message: string): void {
    if (this.closed) return;
    this.closed = true;
    this.clearFinishTimer();
    this.pendingFrames = [];
    this.abortController.abort();
    this.onDispose();
    this.emit({ type: "error", message });
    this.closeSocket(1011, "error");
  }

  private sendJson(payload: unknown): void {
    if (this.closed || this.ws.readyState !== WS_OPEN) return;
    this.ws.send(JSON.stringify(payload));
  }

  private closeSocket(code: number, reason: string): void {
    try {
      this.ws.close(code, reason);
    } catch {
      // 忽略已关闭或未握手完成时的 close 异常
    }
  }
}

function decodeSocketMessage(data: unknown): string {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
  }
  return "";
}

/**
 * 探测纯 ASR WebSocket 握手与鉴权是否可用（收到 task-started / session.updated 即算通过）。
 */
export function probeVoiceAsrStream(
  credentials: VoiceCredentials,
  createWebSocket: CreateWebSocketFn = defaultCreateWebSocket,
  protocol: VoiceAsrProtocol = VOICE_BUILTIN_MODELS.asrProtocol,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const taskId = randomUUID();
    const url =
      protocol === "dashscope-ws-inference"
        ? dashScopeWsInferenceUrl(credentials.baseURL)
        : dashScopeWsRealtimeUrl(credentials.baseURL, credentials.asrModel);

    let settled = false;
    let sessionUpdateSent = false;
    const ws = createWebSocket(url, {
      Authorization: `Bearer ${credentials.apiKey}`,
    });

    const timer = setTimeout(() => {
      finishError(mt("voice.probeTimeout"));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      try {
        ws.close(1000, "probe-done");
      } catch {
        // 忽略关闭异常
      }
    };

    const finishOk = () => {
      if (settled) return;
      settled = true;
      if (ws.readyState === WS_OPEN) {
        try {
          if (protocol === "dashscope-ws-inference") {
            ws.send(
              JSON.stringify({
                header: { action: "finish-task", task_id: taskId, streaming: "duplex" },
                payload: { input: {} },
              }),
            );
          } else {
            ws.send(JSON.stringify({ type: "session.finish" }));
          }
        } catch {
          // 探测已通过，忽略结束指令发送异常
        }
      }
      cleanup();
      resolve();
    };

    const finishError = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    ws.addEventListener("open", () => {
      if (settled) return;
      if (protocol === "dashscope-ws-inference") {
        ws.send(JSON.stringify(buildInferenceRunTaskPayload(taskId, credentials.asrModel)));
      } else if (!sessionUpdateSent) {
        sessionUpdateSent = true;
        ws.send(JSON.stringify(buildRealtimeSessionUpdatePayload()));
      }
    });

    ws.addEventListener("message", (event) => {
      if (settled) return;
      const raw = decodeSocketMessage(event.data);
      if (!raw) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }
      if (protocol === "dashscope-ws-inference") {
        const msg = parsed as InferenceMessage;
        if (msg.header?.event === "task-started") {
          finishOk();
          return;
        }
        if (msg.header?.event === "task-failed") {
          finishError(
            msg.header?.error_message ||
              msg.header?.message ||
              msg.payload?.message ||
              mt("voice.probeTaskFailed"),
          );
        }
        return;
      }

      const msg = parsed as RealtimeMessage;
      if (msg.type === "session.created" && !sessionUpdateSent) {
        sessionUpdateSent = true;
        if (ws.readyState === WS_OPEN) {
          ws.send(JSON.stringify(buildRealtimeSessionUpdatePayload()));
        }
        return;
      }
      if (msg.type === "session.updated") {
        finishOk();
        return;
      }
      if (msg.type === "error") {
        finishError(msg.error?.message || msg.message || mt("voice.probeInitFailed"));
      }
    });

    ws.addEventListener("error", (event) => {
      finishError(event.message || mt("voice.probeConnectFailed"));
    });

    ws.addEventListener("close", (event) => {
      if (!settled) {
        finishError(
          event.reason
            ? mt("voice.probeClosedReason", { reason: event.reason })
            : mt("voice.probeClosed"),
        );
      }
    });
  });
}

/**
 * 双段连接测试：同时校验纯语音识别 WebSocket 与轻量去水词模型，哪段不通就明确报哪段。
 */
export async function testVoiceConnection(
  credentials: VoiceCredentials,
  fetchImpl: typeof fetch = fetch,
  createWebSocket: CreateWebSocketFn = defaultCreateWebSocket,
  protocol: VoiceAsrProtocol = VOICE_BUILTIN_MODELS.asrProtocol,
): Promise<void> {
  const asrCheck = probeVoiceAsrStream(credentials, createWebSocket, protocol).catch((error) => {
    const detail = error instanceof Error ? error.message : mt("quota.unknownError");
    throw new Error(mt("voice.testAsrFailed", { detail }));
  });

  const polishCheck = credentials.polishEnabled
    ? testVoicePolishConnection(credentials, fetchImpl).catch((error) => {
        const detail = error instanceof Error ? error.message : mt("quota.unknownError");
        throw new Error(mt("voice.testPolishFailed", { detail }));
      })
    : Promise.resolve();

  await Promise.all([asrCheck, polishCheck]);
}

export class VoiceStreams {
  private readonly sessions = new Map<string, VoiceStreamSession>();
  private readonly pendingStarts = new Set<string>();
  private readonly pendingFinishes = new Set<string>();
  private readonly getCredentials: () => Promise<VoiceCredentials>;
  private readonly fetchImpl: typeof fetch;
  private readonly createWebSocket: CreateWebSocketFn;
  private readonly protocol: VoiceAsrProtocol;

  constructor(
    getCredentials: () => Promise<VoiceCredentials>,
    fetchImpl: typeof fetch = fetch,
    createWebSocket: CreateWebSocketFn = defaultCreateWebSocket,
    protocol: VoiceAsrProtocol = VOICE_BUILTIN_MODELS.asrProtocol,
  ) {
    this.getCredentials = getCredentials;
    this.fetchImpl = fetchImpl;
    this.createWebSocket = createWebSocket;
    this.protocol = protocol;
  }

  async start(id: string, emit: (event: VoiceStreamEvent) => void): Promise<void> {
    this.cancel(id);
    this.pendingStarts.add(id);

    try {
      const credentials = await this.getCredentials();
      if (!this.pendingStarts.has(id)) return;

      const session = new VoiceStreamSession({
        id,
        credentials,
        protocol: this.protocol,
        emit,
        fetchImpl: this.fetchImpl,
        createWebSocket: this.createWebSocket,
        onDispose: () => {
          if (this.sessions.get(id) === session) {
            this.sessions.delete(id);
          }
        },
      });
      this.sessions.set(id, session);
      if (this.pendingFinishes.delete(id)) {
        session.finish();
      }
    } finally {
      this.pendingStarts.delete(id);
      this.pendingFinishes.delete(id);
    }
  }

  pushAudio(id: string, pcm16: Uint8Array): void {
    this.sessions.get(id)?.pushAudio(pcm16);
  }

  finish(id: string): void {
    if (this.pendingStarts.has(id)) {
      this.pendingFinishes.add(id);
      return;
    }
    this.sessions.get(id)?.finish();
  }

  cancel(id: string): void {
    this.pendingStarts.delete(id);
    this.pendingFinishes.delete(id);
    const existing = this.sessions.get(id);
    if (!existing) return;
    this.sessions.delete(id);
    existing.cancel();
  }

  cancelAll(): void {
    this.pendingStarts.clear();
    this.pendingFinishes.clear();
    for (const session of [...this.sessions.values()]) {
      session.cancel();
    }
    this.sessions.clear();
  }
}
