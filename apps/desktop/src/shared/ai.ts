export const AI_PROVIDER_IDS = [
  "dashscope",
  "deepseek",
  "openai",
  "google",
  "xai",
  "custom",
] as const;

export type AIProviderId = (typeof AI_PROVIDER_IDS)[number];

export const SCREENSHOT_TARGET_LANGUAGES = ["auto", "zh-CN", "en", "ja", "ko"] as const;

export type ScreenshotTargetLanguage = (typeof SCREENSHOT_TARGET_LANGUAGES)[number];

export const DASHSCOPE_REGION_URLS = {
  beijing: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  singapore: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
} as const;

export type AIProviderMeta = {
  label: string;
  baseURL: string;
  defaultNotesModel: string;
  defaultTranslateModel: string;
  defaultVoiceAsrModel?: string;
  defaultVoicePolishModel?: string;
};

export const AI_PROVIDER_DEFAULTS: Record<AIProviderId, AIProviderMeta> = {
  dashscope: {
    label: "阿里云百炼",
    baseURL: DASHSCOPE_REGION_URLS.beijing,
    defaultNotesModel: "qwen-plus",
    defaultTranslateModel: "qwen-flash",
    defaultVoiceAsrModel: "qwen3-asr-flash",
    defaultVoicePolishModel: "qwen-flash",
  },
  deepseek: {
    label: "DeepSeek",
    baseURL: "https://api.deepseek.com",
    defaultNotesModel: "deepseek-chat",
    defaultTranslateModel: "deepseek-chat",
  },
  openai: {
    label: "OpenAI",
    baseURL: "https://api.openai.com/v1",
    defaultNotesModel: "gpt-4o-mini",
    defaultTranslateModel: "gpt-4o-mini",
  },
  google: {
    label: "Google Gemini",
    baseURL: "https://generativelanguage.googleapis.com/v1beta",
    defaultNotesModel: "gemini-2.5-flash",
    defaultTranslateModel: "gemini-2.5-flash",
  },
  xai: {
    label: "xAI Grok",
    baseURL: "https://api.x.ai/v1",
    defaultNotesModel: "grok-3-mini",
    defaultTranslateModel: "grok-3-mini",
  },
  custom: {
    label: "自定义 OpenAI 兼容",
    baseURL: "https://api.example.com/v1",
    defaultNotesModel: "",
    defaultTranslateModel: "",
  },
};

export type AIProviderConfig = {
  id: AIProviderId;
  baseURL: string;
  hasKey: boolean;
};

export type AIProviderConfigInput = {
  id: AIProviderId;
  baseURL: string;
  apiKey?: string;
};

export type AINotesFeatureConfig = {
  provider: AIProviderId;
  model: string;
};

export type AIVoiceFeatureConfig = {
  provider: AIProviderId;
  asrModel: string;
  polishEnabled: boolean;
  polishModel: string;
};

export type AIScreenshotTranslateFeatureConfig = {
  provider: AIProviderId;
  model: string;
  targetLanguage: ScreenshotTargetLanguage;
};

export type AISettings = {
  providers: Record<AIProviderId, AIProviderConfig>;
  notes: AINotesFeatureConfig;
  voice: AIVoiceFeatureConfig;
  screenshotTranslate: AIScreenshotTranslateFeatureConfig;
};

export type AISettingsInput = {
  provider?: AIProviderConfigInput;
  providers?: Partial<Record<AIProviderId, Omit<AIProviderConfigInput, "id">>>;
  notes?: AINotesFeatureConfig;
  voice?: AIVoiceFeatureConfig;
  screenshotTranslate?: AIScreenshotTranslateFeatureConfig;
};

export type AITestFeature = "notes" | "voice" | "screenshotTranslate";
