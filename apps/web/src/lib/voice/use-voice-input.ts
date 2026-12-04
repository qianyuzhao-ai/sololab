import { isStreamingAsrModel, type VoiceStreamEvent } from "@sololab/desktop/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { desktop, isDesktop } from "../platform.ts";
import { VoiceRecorder, type VoiceRecorderSegment } from "./audio-recorder.ts";

export type VoiceInputStatus = "idle" | "recording" | "transcribing" | "polishing";
export type VoiceInputMode = "stream" | "vad";
export type VoiceSegmentState = "asr" | "polishing" | "done";

export interface VoicePendingRange {
  start: number;
  end: number;
}

export interface VoiceDraftSegment {
  id: string;
  text: string;
  state: VoiceSegmentState;
}

interface UseVoiceInputOptions {
  /** 读取当前输入框内容和光标位置。 */
  getDraftSnapshot: () => { text: string; cursor: number };
  /** 写回输入框文本与新的光标位置（不应触发手动编辑取消）。 */
  applyDraft: (nextText: string, nextCursor: number) => void;
}

interface VoiceSessionState {
  mode: VoiceInputMode;
  prefix: string;
  suffix: string;
  segments: VoiceDraftSegment[];
  activeJobIds: Set<string>;
  streamId: string | null;
  hadAnySegment: boolean;
  stopped: boolean;
  disposed: boolean;
}

/**
 * 拼接多段语音文本：英文单词/数字/句尾标点与后续英文数字间补空格，中文与中英混排直接相连。
 */
export function joinVoiceSegments(parts: readonly string[]): string {
  const nonEmpty = parts.filter((part) => part.length > 0);
  if (nonEmpty.length === 0) return "";
  let joined = nonEmpty[0] ?? "";
  for (let i = 1; i < nonEmpty.length; i++) {
    const next = nonEmpty[i] ?? "";
    const needsSpace = /[A-Za-z0-9.!?]$/.test(joined) && /^[A-Za-z0-9]/.test(next);
    joined += needsSpace ? ` ${next}` : next;
  }
  return joined;
}

/**
 * 合成当前草稿和单个连续灰色待确认区间：
 * 头部连续 done 的段落转为正常白色文本，其余未定稿/整理中段落保持灰色。
 */
export function composeVoiceDraft(
  prefix: string,
  suffix: string,
  segments: readonly VoiceDraftSegment[],
): { text: string; cursor: number; pendingRange: VoicePendingRange | null } {
  const nonEmpty = segments.filter((segment) => segment.text.length > 0);
  if (nonEmpty.length === 0) {
    return {
      text: `${prefix}${suffix}`,
      cursor: prefix.length,
      pendingRange: null,
    };
  }

  let doneCount = 0;
  while (doneCount < nonEmpty.length && nonEmpty[doneCount]?.state === "done") {
    doneCount += 1;
  }

  const committedBody = joinVoiceSegments(nonEmpty.slice(0, doneCount).map((s) => s.text));
  const fullBody = joinVoiceSegments(nonEmpty.map((s) => s.text));
  const text = `${prefix}${fullBody}${suffix}`;
  const cursor = prefix.length + fullBody.length;

  const pendingRange =
    fullBody.length > committedBody.length
      ? {
          start: prefix.length + committedBody.length,
          end: prefix.length + fullBody.length,
        }
      : null;

  return { text, cursor, pendingRange };
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useVoiceInput({ getDraftSnapshot, applyDraft }: UseVoiceInputOptions) {
  const [status, setStatus] = useState<VoiceInputStatus>("idle");
  const [mode, setMode] = useState<VoiceInputMode | null>(null);
  const [pendingRange, setPendingRange] = useState<VoicePendingRange | null>(null);
  const [error, setError] = useState<string>();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const statusRef = useRef<VoiceInputStatus>("idle");
  statusRef.current = status;
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const sessionRef = useRef<VoiceSessionState | null>(null);
  const getDraftSnapshotRef = useRef(getDraftSnapshot);
  getDraftSnapshotRef.current = getDraftSnapshot;
  const applyDraftRef = useRef(applyDraft);
  applyDraftRef.current = applyDraft;

  useEffect(() => {
    if (status !== "recording") {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [status]);

  const disposeSession = useCallback((session: VoiceSessionState | null) => {
    if (!session || session.disposed) return;
    session.disposed = true;
    if (sessionRef.current === session) {
      sessionRef.current = null;
    }
    recorderRef.current?.cancel();
    if (isDesktop) {
      if (session.streamId) {
        void desktop().voice.cancelStream(session.streamId);
      }
      for (const jobId of session.activeJobIds) {
        void desktop().voice.cancel(jobId);
      }
    }
    session.activeJobIds.clear();
  }, []);

  const syncDraft = useCallback((session: VoiceSessionState) => {
    if (session.disposed || sessionRef.current !== session) return;
    const composed = composeVoiceDraft(session.prefix, session.suffix, session.segments);
    applyDraftRef.current(composed.text, composed.cursor);
    setPendingRange(composed.pendingRange);
  }, []);

  const refreshPostStopStatus = useCallback((session: VoiceSessionState) => {
    if (session.disposed || sessionRef.current !== session || !session.stopped) return;
    if (session.mode === "vad" && session.activeJobIds.size === 0) {
      session.disposed = true;
      sessionRef.current = null;
      setPendingRange(null);
      setStatus("idle");
      setMode(null);
      return;
    }
    const hasAsrPending = session.segments.some((segment) => segment.state === "asr");
    setStatus(hasAsrPending ? "transcribing" : "polishing");
  }, []);

  const abortWithError = useCallback(
    (session: VoiceSessionState, message: string) => {
      if (session.disposed || sessionRef.current !== session) return;
      disposeSession(session);
      setPendingRange(null);
      setStatus("idle");
      setMode(null);
      if (message.includes("API Key")) setNeedsSetup(true);
      setError(message);
    },
    [disposeSession],
  );

  const upsertSegment = useCallback(
    (session: VoiceSessionState, id: string, text: string, state: VoiceSegmentState) => {
      const existing = session.segments.find((segment) => segment.id === id);
      if (existing) {
        existing.text = text;
        existing.state = state;
      } else {
        session.segments.push({ id, text, state });
      }
      syncDraft(session);
    },
    [syncDraft],
  );

  const removeEmptySegment = useCallback(
    (session: VoiceSessionState, id: string) => {
      const idx = session.segments.findIndex((segment) => segment.id === id);
      if (idx === -1) return;
      session.segments.splice(idx, 1);
      syncDraft(session);
    },
    [syncDraft],
  );

  const startVadSegmentJob = useCallback(
    async (session: VoiceSessionState, segment: VoiceRecorderSegment) => {
      if (!segment.audioBase64 || session.disposed || sessionRef.current !== session) return;
      session.hadAnySegment = true;
      const segId = createId("voice-seg");
      session.activeJobIds.add(segId);
      session.segments.push({ id: segId, text: "", state: "asr" });

      try {
        await desktop().voice.start(
          segId,
          { audioBase64: segment.audioBase64, mimeType: "audio/wav" },
          (event) => {
            if (session.disposed || sessionRef.current !== session) return;

            if (event.type === "asr-delta") {
              const target = session.segments.find((item) => item.id === segId);
              const nextText = `${target?.text ?? ""}${event.text}`;
              upsertSegment(session, segId, nextText, "asr");
              return;
            }

            if (event.type === "asr-done") {
              const trimmed = event.text.trim();
              if (!trimmed) {
                removeEmptySegment(session, segId);
              } else {
                upsertSegment(session, segId, trimmed, "polishing");
              }
              refreshPostStopStatus(session);
              return;
            }

            if (event.type === "polished") {
              session.activeJobIds.delete(segId);
              const trimmed = event.text.trim();
              if (!trimmed) {
                removeEmptySegment(session, segId);
              } else {
                upsertSegment(session, segId, trimmed, "done");
              }
              refreshPostStopStatus(session);
              return;
            }

            if (event.type === "error") {
              session.activeJobIds.delete(segId);
              abortWithError(session, event.message);
            }
          },
        );
      } catch (reason) {
        session.activeJobIds.delete(segId);
        const message = reason instanceof Error ? reason.message : "语音识别启动失败";
        abortWithError(session, message);
      }
    },
    [abortWithError, refreshPostStopStatus, removeEmptySegment, upsertSegment],
  );

  const handleStreamEvent = useCallback(
    (session: VoiceSessionState, event: VoiceStreamEvent) => {
      if (session.disposed || sessionRef.current !== session) return;

      if (event.type === "segment-update") {
        session.hadAnySegment = true;
        upsertSegment(session, event.segmentId, event.text, "asr");
        return;
      }

      if (event.type === "segment-committed") {
        session.hadAnySegment = true;
        if (!event.text.trim()) {
          removeEmptySegment(session, event.segmentId);
        } else {
          upsertSegment(session, event.segmentId, event.text, "polishing");
        }
        refreshPostStopStatus(session);
        return;
      }

      if (event.type === "segment-polished") {
        if (!event.text.trim()) {
          removeEmptySegment(session, event.segmentId);
        } else {
          upsertSegment(session, event.segmentId, event.text, "done");
        }
        refreshPostStopStatus(session);
        return;
      }

      if (event.type === "session-done") {
        disposeSession(session);
        setPendingRange(null);
        setStatus("idle");
        setMode(null);
        return;
      }

      if (event.type === "error") {
        abortWithError(session, event.message);
      }
    },
    [abortWithError, disposeSession, refreshPostStopStatus, removeEmptySegment, upsertSegment],
  );

  const cancel = useCallback(() => {
    disposeSession(sessionRef.current);
    setPendingRange(null);
    setStatus("idle");
    setMode(null);
  }, [disposeSession]);

  useEffect(() => {
    return () => {
      disposeSession(sessionRef.current);
    };
  }, [disposeSession]);

  /** 用户手动编辑草稿时调用：静默中止当前语音录音和后续覆盖，不干扰用户输入。 */
  const notifyManualEdit = useCallback(() => {
    const current = sessionRef.current;
    if (current) {
      disposeSession(current);
      setStatus("idle");
      setMode(null);
    }
    setPendingRange(null);
  }, [disposeSession]);

  const clearError = useCallback(() => {
    setError(undefined);
    setNeedsSetup(false);
  }, []);

  const startRecording = useCallback(async () => {
    setError(undefined);
    setNeedsSetup(false);

    if (!isDesktop) {
      setError("请在 Mac App 中使用语音输入");
      return;
    }

    disposeSession(sessionRef.current);

    const snapshot = getDraftSnapshotRef.current();
    const pos = Math.max(0, Math.min(snapshot.cursor, snapshot.text.length));
    const session: VoiceSessionState = {
      mode: "vad",
      prefix: snapshot.text.slice(0, pos),
      suffix: snapshot.text.slice(pos),
      segments: [],
      activeJobIds: new Set(),
      streamId: null,
      hadAnySegment: false,
      stopped: false,
      disposed: false,
    };
    sessionRef.current = session;

    try {
      const settings = await desktop().voice.settings();
      if (session.disposed || sessionRef.current !== session) return;
      if (!settings.hasKey) {
        disposeSession(session);
        setNeedsSetup(true);
        setError("尚未配置 DashScope API Key");
        return;
      }

      const granted = await desktop().voice.requestMicrophonePermission();
      if (session.disposed || sessionRef.current !== session) return;
      if (!granted) {
        disposeSession(session);
        setError("未获得麦克风权限，请在「系统设置 → 隐私与安全性 → 麦克风」中允许 SoloLab。");
        return;
      }

      if (!recorderRef.current) recorderRef.current = new VoiceRecorder();
      const useStream = isStreamingAsrModel(settings.asrModel);
      session.mode = useStream ? "stream" : "vad";

      if (useStream) {
        const streamId = createId("voice-stream");
        session.streamId = streamId;
        await desktop().voice.startStream(streamId, (event) => handleStreamEvent(session, event));
        if (session.disposed || sessionRef.current !== session) {
          void desktop().voice.cancelStream(streamId);
          return;
        }
        await recorderRef.current.start({
          onPcmChunk: (pcm16Bytes) => {
            if (session.disposed || sessionRef.current !== session || !session.streamId) return;
            void desktop().voice.pushStreamAudio(session.streamId, pcm16Bytes);
          },
        });
      } else {
        await recorderRef.current.start({
          onSegment: (segment) => {
            void startVadSegmentJob(session, segment);
          },
        });
      }

      if (session.disposed || sessionRef.current !== session) {
        recorderRef.current.cancel();
        return;
      }
      setMode(session.mode);
      setStatus("recording");
    } catch (reason) {
      disposeSession(session);
      setStatus("idle");
      setMode(null);
      setError(reason instanceof Error ? reason.message : "无法启动麦克风录音");
    }
  }, [disposeSession, handleStreamEvent, startVadSegmentJob]);

  const stopRecordingAndFinish = useCallback(async () => {
    const session = sessionRef.current;
    const recorder = recorderRef.current;
    if (!session || session.disposed || !recorder) {
      setStatus("idle");
      setMode(null);
      return;
    }

    session.stopped = true;
    const tail = recorder.stop();

    if (session.mode === "stream") {
      if (!session.streamId) {
        disposeSession(session);
        setStatus("idle");
        setMode(null);
        return;
      }
      const hasAsrPending = session.segments.some((s) => s.state === "asr");
      setStatus(hasAsrPending || session.segments.length === 0 ? "transcribing" : "polishing");
      try {
        await desktop().voice.finishStream(session.streamId);
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : "结束实时转写失败";
        abortWithError(session, message);
      }
      return;
    }

    if (tail.audioBase64) {
      void startVadSegmentJob(session, tail);
    }

    if (session.activeJobIds.size === 0) {
      const hadAny = session.hadAnySegment;
      disposeSession(session);
      setPendingRange(null);
      setStatus("idle");
      setMode(null);
      if (!hadAny) {
        setError("说话时间太短，没有录到有效语音");
      }
      return;
    }

    refreshPostStopStatus(session);
  }, [abortWithError, disposeSession, refreshPostStopStatus, startVadSegmentJob]);

  const toggle = useCallback(() => {
    if (statusRef.current === "idle") {
      void startRecording();
      return;
    }
    if (statusRef.current === "recording") {
      void stopRecordingAndFinish();
      return;
    }
    cancel();
  }, [cancel, startRecording, stopRecordingAndFinish]);

  return {
    status,
    mode,
    pendingRange,
    error,
    needsSetup,
    elapsedSeconds,
    toggle,
    cancel,
    notifyManualEdit,
    clearError,
  };
}
