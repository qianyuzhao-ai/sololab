import type { UIMessage, UIMessageChunk } from "ai";

export type NotesAIProvider = "openai" | "google" | "xai" | "deepseek";
export type NotesAISettings = {
  provider: NotesAIProvider;
  model: string;
  baseURL: string;
  hasKey: boolean;
};
export type NotesAISettingsInput = Omit<NotesAISettings, "hasKey"> & { apiKey?: string };

export type NotesAIRequest = {
  messages: UIMessage[];
  toolDefinitions: Record<string, unknown>;
};

export type NotesAIEvent =
  | { type: "chunk"; chunk: UIMessageChunk }
  | { type: "end" }
  | { type: "error"; message: string };

/** 每个请求单独订阅；start 完成表示请求已接收，不表示生成结束。 */
export interface NotesAIPort {
  start(id: string, request: NotesAIRequest, onEvent: (event: NotesAIEvent) => void): Promise<void>;
  cancel(id: string): Promise<void>;
}
