import { useCallback, useEffect, useRef, useState } from "react";
import { desktop, isDesktop } from "../platform.ts";
import { VoiceRecorder } from "./audio-recorder.ts";

export type VoiceInputStatus = "idle" | "recording" | "transcribing" | "polishing";

export interface VoicePendingRange {
  start: number;
  end: number;
}

interface UseVoiceInputOptions {
  /** 读取当前输入框内容和光标位置。 */
  getDraftSnapshot: () => { text: string; cursor: number };
  /** 写回输入框文本与新的光标位置（不应触发手动编辑取消）。 */
  applyDraft: (nextText: string, nextCursor: number) => void;
}

interface AnchorState {
  prefix: string;
  suffix: string;
  raw: string;
  cancelledByEdit: boolean;
}

export function useVoiceInput({ getDraftSnapshot, applyDraft }: UseVoiceInputOptions) {
  const [status, setStatus] = useState<VoiceInputStatus>("idle");
  const [pendingRange, setPendingRange] = useState<VoicePendingRange | null>(null);
  const [error, setError] = useState<string>();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const statusRef = useRef<VoiceInputStatus>("idle");
  statusRef.current = status;
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const jobIdRef = useRef<string | null>(null);
  const anchorRef = useRef<AnchorState | null>(null);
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

  const cancel = useCallback(() => {
    recorderRef.current?.cancel();
    const activeJob = jobIdRef.current;
    jobIdRef.current = null;
    if (activeJob && isDesktop) {
      void desktop().voice.cancel(activeJob);
    }
    anchorRef.current = null;
    setPendingRange(null);
    setStatus("idle");
  }, []);

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      if (jobIdRef.current && isDesktop) {
        void desktop().voice.cancel(jobIdRef.current);
      }
    };
  }, []);

  /** 用户手动编辑草稿时调用：立刻解除灰色态并停止后续覆盖替换。 */
  const notifyManualEdit = useCallback(() => {
    if (anchorRef.current) {
      anchorRef.current.cancelledByEdit = true;
    }
    setPendingRange(null);
  }, []);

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

    try {
      const settings = await desktop().voice.settings();
      if (!settings.hasKey) {
        setNeedsSetup(true);
        setError("尚未配置 DashScope API Key");
        return;
      }
      const granted = await desktop().voice.requestMicrophonePermission();
      if (!granted) {
        setError("未获得麦克风权限，请在「系统设置 → 隐私与安全性 → 麦克风」中允许 SoloLab。");
        return;
      }

      if (!recorderRef.current) recorderRef.current = new VoiceRecorder();
      await recorderRef.current.start();
      setStatus("recording");
    } catch (reason) {
      recorderRef.current?.cancel();
      setStatus("idle");
      setError(reason instanceof Error ? reason.message : "无法启动麦克风录音");
    }
  }, []);

  const stopRecordingAndTranscribe = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder) {
      setStatus("idle");
      return;
    }

    const { audioBase64 } = recorder.stop();
    if (!audioBase64) {
      setStatus("idle");
      setError("说话时间太短，没有录到有效语音");
      return;
    }

    const snapshot = getDraftSnapshotRef.current();
    const pos = Math.max(0, Math.min(snapshot.cursor, snapshot.text.length));
    const anchor: AnchorState = {
      prefix: snapshot.text.slice(0, pos),
      suffix: snapshot.text.slice(pos),
      raw: "",
      cancelledByEdit: false,
    };
    anchorRef.current = anchor;

    const jobId = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    jobIdRef.current = jobId;
    setStatus("transcribing");
    setPendingRange({ start: anchor.prefix.length, end: anchor.prefix.length });

    try {
      await desktop().voice.start(jobId, { audioBase64, mimeType: "audio/wav" }, (event) => {
        if (jobIdRef.current !== jobId) return;

        if (event.type === "asr-delta") {
          if (anchor.cancelledByEdit) return;
          anchor.raw += event.text;
          const nextText = `${anchor.prefix}${anchor.raw}${anchor.suffix}`;
          const nextEnd = anchor.prefix.length + anchor.raw.length;
          applyDraftRef.current(nextText, nextEnd);
          setPendingRange({ start: anchor.prefix.length, end: nextEnd });
          return;
        }

        if (event.type === "asr-done") {
          if (!anchor.cancelledByEdit && event.text) {
            anchor.raw = event.text;
            const nextText = `${anchor.prefix}${anchor.raw}${anchor.suffix}`;
            const nextEnd = anchor.prefix.length + anchor.raw.length;
            applyDraftRef.current(nextText, nextEnd);
            setPendingRange({ start: anchor.prefix.length, end: nextEnd });
          }
          setStatus("polishing");
          return;
        }

        if (event.type === "polished") {
          jobIdRef.current = null;
          anchorRef.current = null;
          if (!anchor.cancelledByEdit) {
            const finalText = event.text;
            const nextText = `${anchor.prefix}${finalText}${anchor.suffix}`;
            const nextEnd = anchor.prefix.length + finalText.length;
            applyDraftRef.current(nextText, nextEnd);
          }
          setPendingRange(null);
          setStatus("idle");
          return;
        }

        if (event.type === "error") {
          jobIdRef.current = null;
          anchorRef.current = null;
          setPendingRange(null);
          setStatus("idle");
          if (event.message.includes("API Key")) setNeedsSetup(true);
          setError(event.message);
        }
      });
    } catch (reason) {
      if (jobIdRef.current !== jobId) return;
      jobIdRef.current = null;
      anchorRef.current = null;
      setPendingRange(null);
      setStatus("idle");
      const message = reason instanceof Error ? reason.message : "语音识别启动失败";
      if (message.includes("API Key")) setNeedsSetup(true);
      setError(message);
    }
  }, []);

  const toggle = useCallback(() => {
    if (statusRef.current === "idle") {
      void startRecording();
      return;
    }
    if (statusRef.current === "recording") {
      void stopRecordingAndTranscribe();
      return;
    }
    cancel();
  }, [cancel, startRecording, stopRecordingAndTranscribe]);

  return {
    status,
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
