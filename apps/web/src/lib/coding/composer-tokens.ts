/**
 * Coding 输入框的内联标签（`@` 引用与 `/` 命令）纯逻辑模块：
 * - `@` 选中（MCP/笔记/画布）与 `/` 选中（工作台命令/Agent 命令/全局 Skill）统一作为内联标签留在正文内；
 * - 负责标签文本生成、位置校验、增删偏移维护、外部改字重映射以及发送前解析。
 */
import {
  type AgentPromptInput,
  type AttachmentKind,
  type SkillEntry,
  wrapSkillInvokeBlock,
} from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";
import { type CodingMention, formatMentionsPromptBlock, mentionKey } from "./agent-mentions.ts";
import {
  LOCAL_SLASH_COMMANDS,
  type LocalSlashCommand,
  type LocalSlashCommandId,
  parseLocalSlash,
} from "./agent-slash.ts";
import { formatLocalAttachmentsPromptBlock } from "./local-attachments.ts";

export type CodingSlashToken =
  | {
      kind: "local";
      commandId: LocalSlashCommandId;
      name: string;
      description?: string;
    }
  | {
      kind: "localSkill";
      skill: SkillEntry;
      nativeCommandName?: string;
    }
  | {
      kind: "agent";
      name: string;
      description?: string;
    };

export type ComposerInlineToken =
  | {
      id: string;
      from: number;
      to: number;
      kind: "mention";
      mention: CodingMention;
    }
  | {
      id: string;
      from: number;
      to: number;
      kind: "slash";
      slash: CodingSlashToken;
    };

export type ComposerTokenPayload =
  | { kind: "mention"; mention: CodingMention }
  | { kind: "slash"; slash: CodingSlashToken };

export type ComposerSubmitResolution =
  | { kind: "empty" }
  | { kind: "localSlash"; command: LocalSlashCommand }
  | { kind: "prompt"; blocks: AgentPromptInput[]; label: string };

function normalizeSingleLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

function createTokenId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tok-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 生成内联标签在输入框文本中的单行占位字符串。 */
export function composerTokenLabel(token: ComposerTokenPayload): string {
  if (token.kind === "mention") {
    if (token.mention.kind === "mcp") {
      return `@${normalizeSingleLine(token.mention.label)}`;
    }
    if (token.mention.kind === "canvas") {
      return `@${normalizeSingleLine(token.mention.title) || t("coding.token.untitledCanvas")}`;
    }
    return `@${normalizeSingleLine(token.mention.title) || t("coding.token.untitledNote")}`;
  }
  if (token.slash.kind === "localSkill") {
    return `/${normalizeSingleLine(token.slash.nativeCommandName ?? token.slash.skill.name)}`;
  }
  return `/${normalizeSingleLine(token.slash.name)}`;
}

/** 生成鼠标悬停内联标签时的提示文字。 */
export function composerTokenTooltip(token: ComposerTokenPayload): string {
  if (token.kind === "mention") {
    if (token.mention.kind === "mcp") {
      return t("coding.token.tooltip.mcp", {
        server: token.mention.server,
        label: token.mention.label,
      });
    }
    if (token.mention.kind === "canvas") {
      return t("coding.token.tooltip.canvas", { title: token.mention.title });
    }
    return token.mention.trail
      ? t("coding.token.tooltip.noteWithTrail", {
          trail: token.mention.trail,
          title: token.mention.title,
        })
      : t("coding.token.tooltip.note", { title: token.mention.title });
  }
  if (token.slash.kind === "localSkill") {
    return token.slash.skill.description || token.slash.skill.skillFilePath;
  }
  return token.slash.description || `/${token.slash.name}`;
}

/** 校验并规范化内联标签列表：丢弃越界或正文不匹配的项，按起始位置排序并去重重叠区间。 */
export function sanitizeComposerTokens(
  text: string,
  tokens: readonly ComposerInlineToken[],
): ComposerInlineToken[] {
  const valid: ComposerInlineToken[] = [];
  for (const token of tokens) {
    if (token.from < 0 || token.to <= token.from || token.to > text.length) continue;
    const expected = composerTokenLabel(token);
    if (text.slice(token.from, token.to) !== expected) continue;
    valid.push(token);
  }
  valid.sort((a, b) => a.from - b.from || a.to - b.to);

  const nonOverlapping: ComposerInlineToken[] = [];
  let lastEnd = 0;
  for (const token of valid) {
    if (token.from < lastEnd) continue;
    nonOverlapping.push(token);
    lastEnd = token.to;
  }
  return nonOverlapping;
}

function slashIdentityEqual(a: CodingSlashToken, b: CodingSlashToken): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "local" && b.kind === "local") {
    return a.commandId === b.commandId && a.name === b.name;
  }
  if (a.kind === "localSkill" && b.kind === "localSkill") {
    return a.skill.id === b.skill.id && a.nativeCommandName === b.nativeCommandName;
  }
  if (a.kind === "agent" && b.kind === "agent") {
    return a.name === b.name;
  }
  return false;
}

export function composerTokensEqual(
  a: readonly ComposerInlineToken[],
  b: readonly ComposerInlineToken[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) return false;
    if (
      left.id !== right.id ||
      left.from !== right.from ||
      left.to !== right.to ||
      left.kind !== right.kind
    ) {
      return false;
    }
    if (left.kind === "mention" && right.kind === "mention") {
      if (mentionKey(left.mention) !== mentionKey(right.mention)) return false;
      continue;
    }
    if (left.kind === "slash" && right.kind === "slash") {
      if (!slashIdentityEqual(left.slash, right.slash)) return false;
      continue;
    }
    return false;
  }
  return true;
}

/**
 * 在指定区间插入一个内联标签（替换 `@query` / `/query` 或直接插在光标处），
 * 同步重算后面已有标签的位置，并返回最新文本、标签列表和光标位置。
 */
export function insertComposerToken(input: {
  text: string;
  tokens: readonly ComposerInlineToken[];
  replaceFrom: number;
  replaceTo: number;
  token: ComposerTokenPayload;
  appendSpace?: boolean;
  prependSpaceIfNeeded?: boolean;
  id?: string;
}): {
  text: string;
  tokens: ComposerInlineToken[];
  cursor: number;
} {
  const { text, appendSpace = true, prependSpaceIfNeeded = false } = input;
  const start = clamp(input.replaceFrom, 0, text.length);
  const end = clamp(input.replaceTo, start, text.length);
  const leadingSpace =
    prependSpaceIfNeeded && start > 0 && !/\s/.test(text[start - 1] ?? "") ? " " : "";
  const label = composerTokenLabel(input.token);
  const nextChar = text[end] ?? "";
  const hasTrailingWhitespace = nextChar !== "" && /\s/.test(nextChar);
  const trailingSpace = appendSpace && !hasTrailingWhitespace ? " " : "";

  const inserted = `${leadingSpace}${label}${trailingSpace}`;
  const nextText = `${text.slice(0, start)}${inserted}${text.slice(end)}`;
  const tokenFrom = start + leadingSpace.length;
  const tokenTo = tokenFrom + label.length;
  const cursor = appendSpace
    ? trailingSpace || nextChar === " "
      ? tokenTo + 1
      : tokenTo
    : tokenTo;

  const delta = inserted.length - (end - start);
  const shifted: ComposerInlineToken[] = [];
  for (const existing of input.tokens) {
    if (existing.from < end && existing.to > start) continue;
    if (existing.from >= end) {
      shifted.push({
        ...existing,
        from: existing.from + delta,
        to: existing.to + delta,
      });
    } else {
      shifted.push(existing);
    }
  }

  const created: ComposerInlineToken =
    input.token.kind === "mention"
      ? {
          id: input.id ?? createTokenId(),
          from: tokenFrom,
          to: tokenTo,
          kind: "mention",
          mention: input.token.mention,
        }
      : {
          id: input.id ?? createTokenId(),
          from: tokenFrom,
          to: tokenTo,
          kind: "slash",
          slash: input.token.slash,
        };

  return {
    text: nextText,
    tokens: sanitizeComposerTokens(nextText, [...shifted, created]),
    cursor,
  };
}

/** 按标签 ID 删除一个内联标签，若前后都有空格则折叠掉后方多余空格并更新剩余标签偏移。 */
export function removeComposerToken(
  text: string,
  tokens: readonly ComposerInlineToken[],
  tokenId: string,
): {
  text: string;
  tokens: ComposerInlineToken[];
  cursor: number;
} {
  const target = tokens.find((token) => token.id === tokenId);
  if (!target) {
    return {
      text,
      tokens: sanitizeComposerTokens(text, tokens),
      cursor: text.length,
    };
  }

  const before = text.slice(0, target.from);
  const after = text.slice(target.to);
  const collapseFollowingSpace = before.endsWith(" ") && after.startsWith(" ");
  const deleteFrom = target.from;
  const deleteTo = collapseFollowingSpace ? target.to + 1 : target.to;
  const removedLen = deleteTo - deleteFrom;
  const nextText = `${before}${collapseFollowingSpace ? after.slice(1) : after}`;

  const remaining: ComposerInlineToken[] = [];
  for (const token of tokens) {
    if (token.id === tokenId) continue;
    if (token.from >= deleteTo) {
      remaining.push({
        ...token,
        from: token.from - removedLen,
        to: token.to - removedLen,
      });
    } else if (token.to <= deleteFrom) {
      remaining.push(token);
    }
  }

  return {
    text: nextText,
    tokens: sanitizeComposerTokens(nextText, remaining),
    cursor: deleteFrom,
  };
}

/**
 * 在语音转写或外部程序修改输入框纯文本后，按最长公共前后缀重映射原有内联标签的字符区间。
 */
export function remapComposerTokensForTextEdit(
  prevText: string,
  prevTokens: readonly ComposerInlineToken[],
  nextText: string,
): ComposerInlineToken[] {
  if (prevTokens.length === 0) return [];
  if (prevText === nextText) return sanitizeComposerTokens(nextText, prevTokens);

  const minLen = Math.min(prevText.length, nextText.length);
  let prefixLen = 0;
  while (prefixLen < minLen && prevText[prefixLen] === nextText[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    prevText[prevText.length - 1 - suffixLen] === nextText[nextText.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const prevEditEnd = prevText.length - suffixLen;
  const delta = nextText.length - prevText.length;

  if (prefixLen === 0 && suffixLen === 0 && prevText) {
    const matchIndex = nextText.indexOf(prevText);
    if (matchIndex >= 0 && nextText.indexOf(prevText, matchIndex + 1) === -1) {
      return sanitizeComposerTokens(
        nextText,
        prevTokens.map((token) => ({
          ...token,
          from: token.from + matchIndex,
          to: token.to + matchIndex,
        })),
      );
    }
  }

  const remapped: ComposerInlineToken[] = [];
  for (const token of prevTokens) {
    if (token.to <= prefixLen) {
      remapped.push(token);
    } else if (token.from >= prevEditEnd) {
      remapped.push({
        ...token,
        from: token.from + delta,
        to: token.to + delta,
      });
    }
  }

  return sanitizeComposerTokens(nextText, remapped);
}

/**
 * 提交前解析当前输入框正文、内联标签与文件附件：
 * - 独占句子的本地工作台命令（`/new`、`/diff`、`/status`、`/init`）返回 `localSlash`；
 * - 其余情况组装完整用户消息、按需注入 `<sololab_skill_invoke>`、`<sololab_mentions>` 与文件附件。
 */
export function resolveComposerSubmit(input: {
  text: string;
  tokens: readonly ComposerInlineToken[];
  attachments: readonly { path: string; name: string; kind: AttachmentKind }[];
  supportsImage: boolean;
  localCommands?: readonly LocalSlashCommand[];
}): ComposerSubmitResolution {
  const localCommands = input.localCommands ?? LOCAL_SLASH_COMMANDS;
  const sanitized = sanitizeComposerTokens(input.text, input.tokens);
  const trimmed = input.text.trim();

  if (input.attachments.length === 0) {
    if (sanitized.length === 1) {
      const only = sanitized[0];
      if (
        only?.kind === "slash" &&
        only.slash.kind === "local" &&
        input.text.slice(0, only.from).trim() === "" &&
        input.text.slice(only.to).trim() === ""
      ) {
        const localSlash = only.slash;
        const found = localCommands.find((cmd) => cmd.id === localSlash.commandId);
        if (found) return { kind: "localSlash", command: found };
      }
    } else if (sanitized.length === 0) {
      const parsed = parseLocalSlash(trimmed, [...localCommands]);
      if (parsed) return { kind: "localSlash", command: parsed.command };
    }
  }

  if (!trimmed && input.attachments.length === 0) {
    return { kind: "empty" };
  }

  const blocks: AgentPromptInput[] = [];
  if (trimmed) {
    blocks.push({ type: "text", text: trimmed });
  }

  const uniqueLocalSkills: Array<{
    token: Extract<ComposerInlineToken, { kind: "slash" }>;
    slash: Extract<CodingSlashToken, { kind: "localSkill" }>;
  }> = [];
  const seenSkillIds = new Set<string>();
  for (const token of sanitized) {
    if (token.kind !== "slash" || token.slash.kind !== "localSkill") continue;
    if (seenSkillIds.has(token.slash.skill.id)) continue;
    seenSkillIds.add(token.slash.skill.id);
    uniqueLocalSkills.push({ token, slash: token.slash });
  }

  const leadingWs = input.text.length - input.text.trimStart().length;
  const handledByNativeCommand =
    uniqueLocalSkills.length === 1 &&
    uniqueLocalSkills[0]?.token.from === leadingWs &&
    Boolean(uniqueLocalSkills[0]?.slash.nativeCommandName);

  if (!handledByNativeCommand) {
    for (const item of uniqueLocalSkills) {
      blocks.push({ type: "text", text: wrapSkillInvokeBlock(item.slash.skill) });
    }
  }

  const uniqueMentions: CodingMention[] = [];
  const seenMentionKeys = new Set<string>();
  for (const token of sanitized) {
    if (token.kind !== "mention") continue;
    const key = mentionKey(token.mention);
    if (seenMentionKeys.has(key)) continue;
    seenMentionKeys.add(key);
    uniqueMentions.push(token.mention);
  }
  if (uniqueMentions.length > 0) {
    blocks.push({ type: "text", text: formatMentionsPromptBlock(uniqueMentions) });
  }

  const fileRefs = input.attachments.filter(({ kind }) => kind !== "image" || !input.supportsImage);
  if (fileRefs.length > 0) {
    blocks.push({
      type: "text",
      text: formatLocalAttachmentsPromptBlock(fileRefs),
    });
  }
  if (input.supportsImage) {
    for (const { path, kind } of input.attachments) {
      if (kind === "image") blocks.push({ type: "localImage", path });
    }
  }

  const label = trimmed || input.attachments[0]?.name || t("coding.token.attachmentFallback");
  return { kind: "prompt", blocks, label };
}
