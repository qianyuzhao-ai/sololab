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

export type VoiceEvent =
  | { type: "asr-delta"; text: string }
  | { type: "asr-done"; text: string }
  | { type: "polished"; text: string }
  | { type: "error"; message: string };
