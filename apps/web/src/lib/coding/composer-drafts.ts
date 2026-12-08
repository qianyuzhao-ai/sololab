/**
 * 会话切换与输入框草稿辅助模块：
 * 1. 按会话 ID 或草稿项目路径在内存中保留未发送的输入文字和附件，切换会话不丢草稿；
 * 2. 提供纯函数判断是否需要向服务端发 session/load（避免切回已加载或运行中的会话时清空重放）；
 * 3. 格式化 session/load 的真实报错原因，不再吞掉服务端返回的具体错误。
 */
import type { AttachmentKind } from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";
import type { CodingMention } from "./agent-mentions.ts";
import type { ComposerInlineToken } from "./composer-tokens.ts";
import type { AgentSessionState } from "./session-reducer.ts";

export type ComposerDraftAttachment = {
  path: string;
  name: string;
  kind: AttachmentKind;
};

export type ComposerDraftEntry = {
  text: string;
  attachments: ComposerDraftAttachment[];
  mentions?: CodingMention[];
  tokens?: ComposerInlineToken[];
};

const EMPTY_DRAFT: ComposerDraftEntry = { text: "", attachments: [] };
const drafts = new Map<string, ComposerDraftEntry>();

export function composerDraftKey(input: {
  sessionId?: string;
  draftProject?: string | null;
  draftId?: string;
}): string | undefined {
  if (input.sessionId) return `session:${input.sessionId}`;
  if (input.draftProject !== undefined) {
    const base = `draft:${input.draftProject ?? "__projectless__"}`;
    return input.draftId ? `${base}:${input.draftId}` : base;
  }
  return undefined;
}

export function readComposerDraft(key?: string): ComposerDraftEntry {
  if (!key) return EMPTY_DRAFT;
  const entry = drafts.get(key);
  if (!entry) return EMPTY_DRAFT;
  return {
    text: entry.text,
    attachments: [...entry.attachments],
    ...(entry.mentions?.length ? { mentions: [...entry.mentions] } : {}),
    ...(entry.tokens?.length ? { tokens: [...entry.tokens] } : {}),
  };
}

export function writeComposerDraft(key: string | undefined, entry: ComposerDraftEntry): void {
  if (!key) return;
  const mentions = entry.mentions ?? [];
  const tokens = entry.tokens ?? [];
  if (
    !entry.text &&
    entry.attachments.length === 0 &&
    mentions.length === 0 &&
    tokens.length === 0
  ) {
    drafts.delete(key);
    return;
  }
  drafts.set(key, {
    text: entry.text,
    attachments: [...entry.attachments],
    ...(mentions.length > 0 ? { mentions: [...mentions] } : {}),
    ...(tokens.length > 0 ? { tokens: [...tokens] } : {}),
  });
}

export function clearComposerDraft(key?: string): void {
  if (!key) return;
  drafts.delete(key);
}

/** 仅测试用：清空全局内存草稿表。 */
export function resetComposerDrafts(): void {
  drafts.clear();
}

export function isSessionRunning(state?: AgentSessionState): boolean {
  if (!state) return false;
  return state.turns.some((turn) => turn.status === "inProgress");
}

/**
 * 切换到已有会话时，是否需要向服务端发起 session/load 重放历史：
 * - Agent 不支持 loadSession → 不发；
 * - 显式点击「重试」强制重载 → 发；
 * - 会话正在本机运行中（inProgress）或已经完成过一次加载（hydrated）→ 直接复用内存状态，不清空重放。
 */
export function shouldLoadSessionFromServer(
  state: AgentSessionState | undefined,
  options: { canLoadSession: boolean; forceReload?: boolean },
): boolean {
  if (!options.canLoadSession) return false;
  if (options.forceReload) return true;
  if (!state) return true;
  if (isSessionRunning(state)) return false;
  if (state.hydrated) return false;
  return true;
}

/** 提取 session/load 失败的真实原因，避免笼统报错掩盖问题。 */
export function formatSessionLoadError(error: unknown): string {
  const detail =
    error instanceof Error ? error.message.trim() : typeof error === "string" ? error.trim() : "";
  if (!detail) return t("coding.sessionLoad.failed");
  return t("coding.sessionLoad.failedWithDetail", { detail });
}
