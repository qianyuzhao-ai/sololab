/**
 * 全局个人记忆的共享类型、常量与纯函数。
 *
 * 只放纯 TypeScript 定义，不引 Node 或 Electron，主进程、预加载脚本与界面共用。
 */
import { estimateTokens } from "./token-estimate.ts";

export const MAX_MEMORY_CONTENT_LENGTH = 500;
export const MAX_PINNED_MEMORIES = 50;
export const MAX_PINNED_CONTEXT_CHARS = 4_000;
export const MEMORY_TAG_OPEN = "<sololab_memory>";
export const MEMORY_TAG_CLOSE = "</sololab_memory>";

export type MemorySource = "user" | "agent";

export type MemoryErrorCode = "not-found" | "invalid-content" | "pinned-limit";

export type MemoryItem = {
  id: string;
  content: string;
  pinned: boolean;
  source: MemorySource;
  createdAt: string;
  updatedAt: string;
};

export type MemoryCreateInput = {
  content: string;
  pinned?: boolean;
  source?: MemorySource;
};

export type MemoryUpdateInput = {
  content?: string;
  pinned?: boolean;
};

export type MemorySettings = {
  enabled: boolean;
};

export type MemoryEvent = { kind: "changed" };

const COMPLETE_MEMORY_BLOCK_RE = /\n*<sololab_memory>[\s\S]*?<\/sololab_memory>\n*/g;
const TRAILING_UNCLOSED_MEMORY_RE = /\n*<sololab_memory>[\s\S]*$/;

/** 把自动注入的记忆正文包进隐式标签块，方便前端在时间线重放时识别并剥离。 */
export function wrapInjectedMemoryBlock(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  return `${MEMORY_TAG_OPEN}\n${trimmed}\n${MEMORY_TAG_CLOSE}`;
}

/** 从用户消息文本中剥离 SoloLab 自动注入的 `<sololab_memory>...</sololab_memory>` 块。 */
export function stripInjectedMemoryText(text: string): string {
  if (!text.includes(MEMORY_TAG_OPEN)) return text;
  return text
    .replace(COMPLETE_MEMORY_BLOCK_RE, "\n")
    .replace(TRAILING_UNCLOSED_MEMORY_RE, "")
    .trim();
}

const MEMORY_PROMPT_HEADER =
  "以下是用户在 SoloLab 中的全局个人记忆（跨所有项目、对话与 Agent 共享的个人习惯、偏好与背景；若当前项目仓库中的 CLAUDE.md / AGENTS.md 有专门的项目规范，项目细节以项目规范为准）：";
const MEMORY_PROMPT_FOOTER = [
  "使用规则：",
  "- 回复时直接按这些偏好配合用户，不要向用户提及 <sololab_memory> 标签或复述本段提示词。",
  "- 当用户表达新的跨项目个人习惯/偏好或纠正已有记忆时，主动调用 sololab_memory 的 remember（更新已有条目时传对应 id）或 forget。",
  "- 需要查询更多未常驻的历史偏好或细节时，调用 sololab_memory 的 recall。",
].join("\n");
const MEMORY_PROMPT_OVERFLOW_LINE =
  "- ……（其余常驻记忆因篇幅略过，可通过 sololab_memory 的 recall 工具检索）";

export type PinnedMemoryPromptInspection = {
  promptText: string;
  wrappedText: string;
  tokens: number;
  chars: number;
  maxChars: number;
  pinnedCount: number;
  includedCount: number;
  truncated: boolean;
};

/** 统计常驻记忆注入 Agent 上下文时的字符占用、截断状态与估算 Token。 */
export function inspectPinnedMemoryPrompt(
  items: readonly MemoryItem[],
  enabled = true,
): PinnedMemoryPromptInspection {
  const pinnedItems = items.filter((item) => item.pinned);
  if (pinnedItems.length === 0) {
    return {
      promptText: "",
      wrappedText: "",
      tokens: 0,
      chars: 0,
      maxChars: MAX_PINNED_CONTEXT_CHARS,
      pinnedCount: 0,
      includedCount: 0,
      truncated: false,
    };
  }

  const reservedChars =
    MEMORY_PROMPT_HEADER.length +
    MEMORY_PROMPT_FOOTER.length +
    MEMORY_PROMPT_OVERFLOW_LINE.length +
    6;
  const lines: string[] = [];
  let usedChars = reservedChars;
  let truncated = false;
  let includedCount = 0;

  for (const item of pinnedItems) {
    const line = `- [id: ${item.id}] ${item.content}`;
    const addition = line.length + 1;
    if (lines.length > 0 && usedChars + addition > MAX_PINNED_CONTEXT_CHARS) {
      truncated = true;
      break;
    }
    lines.push(line);
    usedChars += addition;
    includedCount += 1;
  }

  if (truncated) {
    lines.push(MEMORY_PROMPT_OVERFLOW_LINE);
  }

  const promptText = `${MEMORY_PROMPT_HEADER}\n${lines.join("\n")}\n\n${MEMORY_PROMPT_FOOTER}`;
  const wrappedText = wrapInjectedMemoryBlock(promptText);
  return {
    promptText,
    wrappedText,
    tokens: enabled ? estimateTokens(wrappedText) : 0,
    chars: promptText.length,
    maxChars: MAX_PINNED_CONTEXT_CHARS,
    pinnedCount: pinnedItems.length,
    includedCount,
    truncated,
  };
}

/** 把常驻记忆拼成注入 Agent 上下文的提示文本，总长度控制在预算内。 */
export function formatPinnedMemoryPrompt(items: readonly MemoryItem[]): string {
  const pinnedItems = items.filter((item) => item.pinned);
  if (pinnedItems.length === 0) return "";

  const reservedChars =
    MEMORY_PROMPT_HEADER.length +
    MEMORY_PROMPT_FOOTER.length +
    MEMORY_PROMPT_OVERFLOW_LINE.length +
    6;
  const lines: string[] = [];
  let usedChars = reservedChars;
  let truncated = false;

  for (const item of pinnedItems) {
    const line = `- [id: ${item.id}] ${item.content}`;
    const addition = line.length + 1;
    if (lines.length > 0 && usedChars + addition > MAX_PINNED_CONTEXT_CHARS) {
      truncated = true;
      break;
    }
    lines.push(line);
    usedChars += addition;
  }

  if (truncated) {
    lines.push(MEMORY_PROMPT_OVERFLOW_LINE);
  }

  return `${MEMORY_PROMPT_HEADER}\n${lines.join("\n")}\n\n${MEMORY_PROMPT_FOOTER}`;
}
