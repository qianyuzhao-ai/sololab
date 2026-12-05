/**
 * 语音输入内置模型配置：固定走阿里云百炼纯声学实时 ASR + 轻量去水词，不再开放用户自选。
 * 以后模型升级或下架，只改这一处常量即可。
 */
export const VOICE_BUILTIN_MODELS = {
  provider: "dashscope",
  asrProtocol: "dashscope-ws-inference",
  asrModel: "paraformer-realtime-v2",
  polishModel: "qwen-flash",
} as const;

export type VoiceSettings = {
  /** 阿里云百炼 OpenAI 兼容接口地址，默认北京地域。 */
  baseURL: string;
  /** 内置纯语音识别模型。 */
  asrModel: string;
  /** 是否在识别后做口水词清理与语义顺句。 */
  polishEnabled: boolean;
  /** 内置去口水词轻量文本模型。 */
  polishModel: string;
  /** 钥匙串里是否已有阿里云百炼 API Key。 */
  hasKey: boolean;
};

export type VoiceSettingsInput = Omit<VoiceSettings, "hasKey"> & { apiKey?: string };

export type VoiceTranscribeRequest = {
  /** WAV 音频的 base64 字符串（不含 data URL 前缀）。 */
  audioBase64: string;
  /** 音频 MIME 类型，默认 audio/wav。 */
  mimeType?: string;
};

export type VoiceAsrProtocol =
  | "dashscope-ws-inference"
  | "dashscope-ws-realtime"
  | "dashscope-http-native"
  | "openai-http-compatible";

/**
 * 按模型名判断应该走哪种语音识别接入协议（WebSocket 流式 / 原生 HTTP / OpenAI 兼容）。
 */
export function resolveVoiceAsrProtocol(model: string): VoiceAsrProtocol {
  const normalized = model.trim();
  if (/^qwen.*-realtime(?:-|$)/i.test(normalized)) {
    return "dashscope-ws-realtime";
  }
  if (
    /^qwen-audio-.*-(?:streaming|message)(?:-|$)|^(?:paraformer|fun-asr)-realtime(?:-|$)/i.test(
      normalized,
    )
  ) {
    return "dashscope-ws-inference";
  }
  if (/^qwen-audio-/i.test(normalized)) {
    return "dashscope-http-native";
  }
  return "openai-http-compatible";
}

export function isStreamingAsrModel(model: string): boolean {
  const protocol = resolveVoiceAsrProtocol(model);
  return protocol === "dashscope-ws-inference" || protocol === "dashscope-ws-realtime";
}

export type VoiceEvent =
  | { type: "asr-delta"; text: string }
  | { type: "asr-done"; text: string }
  | { type: "polished"; text: string }
  | { type: "error"; message: string };

export type VoiceStreamEvent =
  | { type: "segment-update"; segmentId: string; text: string }
  | { type: "segment-committed"; segmentId: string; text: string }
  | { type: "segment-polished"; segmentId: string; text: string }
  | { type: "session-done" }
  | { type: "error"; message: string };
