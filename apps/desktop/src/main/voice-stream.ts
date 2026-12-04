import { randomUUID } from "node:crypto";
import { resolveVoiceAsrProtocol, type VoiceStreamEvent } from "../shared/voice.ts";
import {
  dashScopeWsInferenceUrl,
  dashScopeWsRealtimeUrl,
  polishTranscript,
} from "./voice-service.ts";
import type { VoiceCredentials } from "./voice-settings.ts";

const SAMPLE_RATE = 16_000;
const MAX_PENDING_FRAMES = 64;
const FINISH_TIMEOUT_MS = 8_000;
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

type StreamProtocol = "dashscope-ws-inference" | "dashscope-ws-realtime";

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

class VoiceStreamSession {
  readonly id: string;
  private readonly credentials: VoiceCredentials;
  private readonly protocol: StreamProtocol;
  private readonly emit: (event: VoiceStreamEvent) => void;
  private readonly fetchImpl: typeof fetch;
  private readonly onDispose: () => void;
  private readonly ws: VoiceWebSocket;

  private readonly taskId = randomUUID();
  private readonly abortController = new AbortController();
  private readonly committedSegments = new Set<string>();
  private readonly realtimeTexts = new Map<string, string>();
  private readonly polishTasks = new Set<Promise<void>>();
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
    protocol: StreamProtocol;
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
        this.sendJson({
          header: {
            action: "run-task",
            task_id: this.taskId,
            streaming: "duplex",
          },
          payload: {
            task_group: "audio",
            task: "asr",
            function: "recognition",
            model: this.credentials.asrModel,
            parameters: {
              format: "pcm",
              sample_rate: SAMPLE_RATE,
              heartbeat: true,
              max_sentence_silence: 800,
            },
            input: {},
          },
        });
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
      this.fail(event.message || "实时语音连接出现异常");
    });

    this.ws.addEventListener("close", (event) => {
      if (this.closed) return;
      if (this.completing || this.finishing) {
        void this.completeSession();
        return;
      }
      const detail = event.reason ? `（${event.reason}）` : "";
      this.fail(`实时语音连接已断开${detail}`);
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
      if (sentence.sentence_end === true && !this.committedSegments.has(segmentId)) {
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
        "实时语音识别失败";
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
        const reason = msg.error?.message || msg.message || "实时语音识别出错";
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
    this.sendJson({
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
    });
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

  private commitSegment(segmentId: string, rawText: string): void {
    const trimmed = rawText.trim();
    this.emit({ type: "segment-committed", segmentId, text: trimmed });
    if (!trimmed || !this.credentials.polishEnabled) {
      this.emit({ type: "segment-polished", segmentId, text: trimmed });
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
        );
      } catch {
        // 单句整理失败时兜底保留原始识别文本，保证口述内容不丢失。
        polished = trimmed;
      }
      if (!this.abortController.signal.aborted && !this.closed) {
        this.emit({ type: "segment-polished", segmentId, text: polished });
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

export class VoiceStreams {
  private readonly sessions = new Map<string, VoiceStreamSession>();
  private readonly pendingStarts = new Set<string>();
  private readonly pendingFinishes = new Set<string>();
  private readonly getCredentials: () => Promise<VoiceCredentials>;
  private readonly fetchImpl: typeof fetch;
  private readonly createWebSocket: CreateWebSocketFn;

  constructor(
    getCredentials: () => Promise<VoiceCredentials>,
    fetchImpl: typeof fetch = fetch,
    createWebSocket: CreateWebSocketFn = defaultCreateWebSocket,
  ) {
    this.getCredentials = getCredentials;
    this.fetchImpl = fetchImpl;
    this.createWebSocket = createWebSocket;
  }

  async start(id: string, emit: (event: VoiceStreamEvent) => void): Promise<void> {
    this.cancel(id);
    this.pendingStarts.add(id);

    try {
      const credentials = await this.getCredentials();
      if (!this.pendingStarts.has(id)) return;

      const protocol = resolveVoiceAsrProtocol(credentials.asrModel);
      if (protocol !== "dashscope-ws-inference" && protocol !== "dashscope-ws-realtime") {
        throw new Error(
          `当前识别模型「${credentials.asrModel}」不支持 WebSocket 流式，请切换流式模型或使用停顿分段模式`,
        );
      }

      const session = new VoiceStreamSession({
        id,
        credentials,
        protocol,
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
