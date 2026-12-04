export type VoiceSettings = {
  /** DashScope OpenAI 兼容接口地址，默认北京地域。 */
  baseURL: string;
  /** 语音识别模型，默认 qwen3-asr-flash。 */
  asrModel: string;
  /** 是否在识别后做口水词清理与语义顺句。 */
  polishEnabled: boolean;
  /** 去口水词用的轻量文本模型，默认 qwen-flash。 */
  polishModel: string;
  /** 钥匙串里是否已有该地址对应的 API Key。 */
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
