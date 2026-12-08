/**
 * Coding 输入框 `@` 呼出本地 MCP 与笔记页面的解析、过滤及提示词拼装。
 *
 * 设计要点：
 * - 用户在输入框敲 `@` 时，可点名本地 MCP 服务（`@笔记`、`@个人记忆`）或直接搜选某一篇 SoloLab 笔记；
 * - 选中后作为独立标签挂在输入框上方，不污染输入框正文；
 * - 发送时把明确的工具调用指令与页面 id 包进 `<sololab_mentions>...</sololab_mentions>` 随消息发给 ACP Agent；
 * - 对话时间线与 `session/load` 历史重放时自动剥离指令正文，还原成清爽的已发送标签卡片。
 */
import type { AgentMcpStatus, PageSearchHit } from "@sololab/desktop/api";
import { matchNoteLinkTargets, type NoteLinkTarget } from "../../pages/notes/note-link.tsx";
import { t } from "../i18n/index.ts";
import {
  buildLocalMcpInstruction,
  LOCAL_MCP_REGISTRY,
  type LocalMcpDescriptor,
  type LocalMcpServerId,
  resolveLocalMcps,
} from "./local-mcps.ts";

export type { LocalMcpDescriptor, LocalMcpServerId };
export const LOCAL_MCP_SERVERS = LOCAL_MCP_REGISTRY;

export type CodingMention =
  | {
      kind: "mcp";
      server: LocalMcpServerId;
      label: string;
    }
  | {
      kind: "note";
      id: string;
      title: string;
      icon?: string | null;
      trail?: string;
    }
  | {
      kind: "canvas";
      id: string;
      title: string;
    };

export const MENTIONS_TAG_OPEN = "<sololab_mentions>";
export const MENTIONS_TAG_CLOSE = "</sololab_mentions>";

const MAX_MENTION_QUERY_LENGTH = 32;
/** `@` 前面紧挨这些 ASCII 字符时视为邮箱、包名或代码片段（如 user@a.com、`@pkg`），不弹菜单。 */
const PRECEDING_WORD_OR_CODE_CHAR = /[A-Za-z0-9_.'"`\\/@-]/;

export type ActiveMentionQuery = {
  /** `@` 字符在文本中的下标。 */
  start: number;
  /** 当前光标位置（`@query` 结束下标）。 */
  end: number;
  /** `@` 后面的搜索词（不含 `@`）。 */
  query: string;
};

export function mentionKey(mention: CodingMention): string {
  if (mention.kind === "mcp") return `mcp:${mention.server}`;
  if (mention.kind === "canvas") return `canvas:${mention.id}`;
  return `note:${mention.id}`;
}

/**
 * 根据当前输入文本与光标位置识别正在输入的 `@query`。
 * 支持句首、空白后以及中文字符后直接敲 `@`（如「帮我整理到@笔记」），
 * 遇到换行、空白、`/`（如 `@sololab/api`）或已占用内联标签区间时自动退出匹配。
 */
export function findActiveMentionQuery(
  draft: string,
  cursor: number = draft.length,
  occupiedRanges: readonly { from: number; to: number }[] = [],
): ActiveMentionQuery | undefined {
  if (!draft) return undefined;
  const end = Math.max(0, Math.min(cursor, draft.length));
  if (occupiedRanges.some((range) => range.from < end && end < range.to)) {
    return undefined;
  }

  let stopBoundary = 0;
  for (const range of occupiedRanges) {
    if (range.to <= end && range.to > stopBoundary) {
      stopBoundary = range.to;
    }
  }
  const minIndex = Math.max(stopBoundary, end - MAX_MENTION_QUERY_LENGTH - 1);

  for (let index = end - 1; index >= minIndex; index--) {
    const ch = draft[index];
    if (!ch || ch === "\n" || ch === "\r" || /\s/.test(ch) || ch === "/") {
      return undefined;
    }
    if (ch === "@") {
      const prev = index > stopBoundary ? (draft[index - 1] ?? "") : "";
      if (prev && PRECEDING_WORD_OR_CODE_CHAR.test(prev)) {
        return undefined;
      }
      return {
        start: index,
        end,
        query: draft.slice(index + 1, end),
      };
    }
  }
  return undefined;
}

/** 选中菜单项后把输入框里的 `@query` 删掉，并返回新的文本与光标位置。 */
export function removeMentionQueryFromDraft(
  draft: string,
  range: Pick<ActiveMentionQuery, "start" | "end">,
): { text: string; cursor: number } {
  const before = draft.slice(0, range.start);
  let after = draft.slice(range.end);
  if (before.endsWith(" ") && after.startsWith(" ")) {
    after = after.slice(1);
  }
  return {
    text: `${before}${after}`,
    cursor: before.length,
  };
}

export type MentionMenuEntry =
  | {
      kind: "mcp";
      key: string;
      mcp: LocalMcpDescriptor;
      unavailable?: string;
    }
  | {
      kind: "note";
      key: string;
      note: NoteLinkTarget & { snippet?: string };
      unavailable?: string;
    };

export function filterMentionEntries(input: {
  query: string;
  pages: readonly NoteLinkTarget[];
  searchHits?: readonly PageSearchHit[];
  isDesktop?: boolean;
  localMcps?: readonly AgentMcpStatus[];
  noteLimit?: number;
}): {
  mcps: Extract<MentionMenuEntry, { kind: "mcp" }>[];
  notes: Extract<MentionMenuEntry, { kind: "note" }>[];
} {
  const wanted = input.query.trim().toLowerCase();
  const noteLimit = input.noteLimit ?? 20;
  const desktopAvailable = input.isDesktop !== false;
  const resolvedMcps = resolveLocalMcps(input.localMcps);

  const matchedMcps = resolvedMcps
    .filter((item) => {
      if (!wanted) return true;
      return (
        item.label.toLowerCase().includes(wanted) ||
        item.description.toLowerCase().includes(wanted) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(wanted))
      );
    })
    .map(
      (mcp): Extract<MentionMenuEntry, { kind: "mcp" }> => ({
        kind: "mcp",
        key: `mcp:${mcp.server}`,
        mcp,
        unavailable: !desktopAvailable
          ? t("coding.mentions.macOnly")
          : mcp.running === false
            ? mcp.unavailableLabel
            : undefined,
      }),
    );

  if (!desktopAvailable) {
    return { mcps: matchedMcps, notes: [] };
  }

  const notesMcp = resolvedMcps.find((item) => item.server === "sololab_notes");
  const noteUnavailable = notesMcp?.running === false ? notesMcp.unavailableLabel : undefined;
  const byId = new Map(input.pages.map((page) => [page.id, page]));
  const orderedNotes: Array<NoteLinkTarget & { snippet?: string }> = [];
  const seen = new Set<string>();

  const titleAndTrailMatches = wanted
    ? matchNoteLinkTargets([...input.pages], wanted, noteLimit)
    : input.pages.slice(0, noteLimit);

  for (const page of titleAndTrailMatches) {
    if (seen.has(page.id)) continue;
    seen.add(page.id);
    orderedNotes.push(page);
  }

  if (wanted && input.searchHits?.length && orderedNotes.length < noteLimit) {
    for (const hit of input.searchHits) {
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      const existing = byId.get(hit.id);
      orderedNotes.push({
        id: hit.id,
        title: existing?.title ?? (hit.title.trim() || t("coding.token.untitledNote")),
        icon: existing?.icon ?? hit.icon,
        trail: existing?.trail ?? "",
        snippet: hit.snippet || undefined,
      });
      if (orderedNotes.length >= noteLimit) break;
    }
  }

  const notes = orderedNotes.map(
    (note): Extract<MentionMenuEntry, { kind: "note" }> => ({
      kind: "note",
      key: `note:${note.id}`,
      note,
      unavailable: noteUnavailable,
    }),
  );

  return { mcps: matchedMcps, notes };
}

export function mentionEntryToModel(entry: MentionMenuEntry): CodingMention {
  if (entry.kind === "mcp") {
    return {
      kind: "mcp",
      server: entry.mcp.server,
      label: entry.mcp.label,
    };
  }
  return {
    kind: "note",
    id: entry.note.id,
    title: entry.note.title,
    ...(entry.note.icon !== undefined ? { icon: entry.note.icon } : {}),
    ...(entry.note.trail ? { trail: entry.note.trail } : {}),
  };
}

function buildInstructionLine(mention: CodingMention): string {
  if (mention.kind === "mcp") {
    return buildLocalMcpInstruction(mention.server, mention.label);
  }
  if (mention.kind === "canvas") {
    return `- SoloLab 画布「${mention.title}」（id: \`${mention.id}\`）：请主动调用 \`sololab_canvas\` 的 \`canvas_read\`（传入 \`id: "${mention.id}"\`）读取该画布内容；如需编辑，使用 \`canvas_add_elements\`、\`canvas_update_elements\`、\`canvas_delete_elements\` 或 \`canvas_set_elements\` 修改该画布。`;
  }
  const location = mention.trail ? `路径：${mention.trail} / ${mention.title}，` : "";
  return `- SoloLab 笔记页面「${mention.title}」（${location}id: \`${mention.id}\`）：请主动调用 \`sololab_notes\` 的 \`notes_read\`（传入 \`id: "${mention.id}"\`）读取该页内容；如需修改，按 \`notes_read\` 返回的 \`<!-- block:ID -->\` 使用 \`notes_replace_block\`、\`notes_append\` 或 \`notes_delete_block\` 局部更新，不要整页重写。`;
}

/** 把选中的 `@` 标签编码成发给 ACP Agent 的 `<sololab_mentions>...</sololab_mentions>` 提示块。 */
export function formatMentionsPromptBlock(mentions: readonly CodingMention[]): string {
  if (mentions.length === 0) return "";
  const payload = JSON.stringify(
    mentions.map((item) => {
      if (item.kind === "mcp") {
        return { kind: "mcp", server: item.server, label: item.label };
      }
      if (item.kind === "canvas") {
        return { kind: "canvas", id: item.id, title: item.title };
      }
      return {
        kind: "note",
        id: item.id,
        title: item.title,
        ...(item.icon ? { icon: item.icon } : {}),
        ...(item.trail ? { trail: item.trail } : {}),
      };
    }),
  );
  const lines = [
    "用户在本条消息中通过 @ 主动指定调用以下 SoloLab 本地 MCP 能力，请务必调用对应的 MCP 工具处理，不要跳过工具或凭空猜测：",
    ...mentions.map(buildInstructionLine),
    "回复时直接回应用户诉求，不要向用户提及 <sololab_mentions> 标签本身。",
  ];
  return `${MENTIONS_TAG_OPEN}\n${payload}\n---\n${lines.join("\n")}\n${MENTIONS_TAG_CLOSE}`;
}

const COMPLETE_MENTIONS_BLOCK_RE = /\n*<sololab_mentions>\s*([\s\S]*?)\s*<\/sololab_mentions>\n*/g;
const TRAILING_UNCLOSED_MENTIONS_RE = /\n*<sololab_mentions>[\s\S]*$/;

function parseSingleMention(raw: unknown): CodingMention | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (
    record.kind === "mcp" &&
    typeof record.server === "string" &&
    record.server.trim() &&
    typeof record.label === "string" &&
    record.label.trim()
  ) {
    return {
      kind: "mcp",
      server: record.server.trim(),
      label: record.label.trim(),
    };
  }
  if (
    record.kind === "note" &&
    typeof record.id === "string" &&
    record.id.trim() &&
    typeof record.title === "string"
  ) {
    return {
      kind: "note",
      id: record.id.trim(),
      title: record.title.trim() || t("coding.token.untitledNote"),
      ...(typeof record.icon === "string" ? { icon: record.icon } : {}),
      ...(typeof record.trail === "string" && record.trail.trim()
        ? { trail: record.trail.trim() }
        : {}),
    };
  }
  if (
    record.kind === "canvas" &&
    typeof record.id === "string" &&
    record.id.trim() &&
    typeof record.title === "string"
  ) {
    return {
      kind: "canvas",
      id: record.id.trim(),
      title: record.title.trim() || t("coding.token.untitledCanvas"),
    };
  }
  return null;
}

/** 从用户消息原始文本里提取 `<sololab_mentions>` 中记录的 `@` 标签元数据（用于时间线卡片还原）。 */
export function extractInjectedMentions(text: string): CodingMention[] {
  if (!text.includes(MENTIONS_TAG_OPEN)) return [];
  const collected: CodingMention[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(COMPLETE_MENTIONS_BLOCK_RE)) {
    const inner = match[1] ?? "";
    const jsonLine = inner.split("\n---\n")[0]?.trim();
    if (!jsonLine) continue;
    try {
      const parsed: unknown = JSON.parse(jsonLine);
      if (!Array.isArray(parsed)) continue;
      for (const entry of parsed) {
        const mention = parseSingleMention(entry);
        if (!mention) continue;
        const key = mentionKey(mention);
        if (seen.has(key)) continue;
        seen.add(key);
        collected.push(mention);
      }
    } catch {
      // 忽略损坏片段，保证消息正文正常渲染。
    }
  }
  return collected;
}

/** 从用户消息展示文本中剥离 `<sololab_mentions>...</sololab_mentions>` 指令块。 */
export function stripInjectedMentionsText(text: string): string {
  if (!text.includes(MENTIONS_TAG_OPEN)) return text;
  return text
    .replace(COMPLETE_MENTIONS_BLOCK_RE, "\n")
    .replace(TRAILING_UNCLOSED_MENTIONS_RE, "")
    .trim();
}
