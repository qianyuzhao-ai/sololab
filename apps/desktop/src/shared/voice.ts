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

export type VoiceAsrProtocol = "dashscope-ws-inference" | "dashscope-ws-realtime";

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

export type VoiceSettingsInput = {
  baseURL: string;
  polishEnabled: boolean;
  apiKey?: string;
};

export type VoiceStreamEvent =
  | { type: "segment-update"; segmentId: string; text: string }
  | { type: "segment-committed"; segmentId: string; text: string }
  | { type: "segment-polished"; segmentId: string; text: string; rawText: string }
  | { type: "session-done" }
  | { type: "error"; message: string };
