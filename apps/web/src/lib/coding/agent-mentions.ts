/**
 * Coding 输入框 `@` 呼出本地 MCP 与笔记页面的解析、过滤及提示词拼装。
 *
 * 设计要点：
 * - 用户在输入框敲 `@` 时，可点名本地 MCP 服务（`@笔记`、`@个人记忆`）或直接搜选某一篇 SoloLab 笔记；
 * - 选中后作为独立标签挂在输入框上方，不污染输入框正文；
 * - 发送时把明确的工具调用指令与页面 id 包进 `<sololab_mentions>...</sololab_mentions>` 随消息发给 ACP Agent；
 * - 对话时间线与 `session/load` 历史重放时自动剥离指令正文，还原成清爽的已发送标签卡片。
 */
import type { PageSearchHit } from "@sololab/desktop/api";
import { matchNoteLinkTargets, type NoteLinkTarget } from "../../pages/notes/note-link.tsx";

export type LocalMcpServerId = "sololab_notes" | "sololab_memory";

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
    };

export type LocalMcpDescriptor = {
  server: LocalMcpServerId;
  label: string;
  description: string;
  keywords: readonly string[];
};

export const LOCAL_MCP_SERVERS: readonly LocalMcpDescriptor[] = [
  {
    server: "sololab_notes",
    label: "笔记",
    description: "调用 SoloLab 笔记 MCP 搜索、读取、新建或按块修改笔记",
    keywords: ["笔记", "biji", "notes", "note", "sololab_notes", "mcp"],
  },
  {
    server: "sololab_memory",
    label: "个人记忆",
    description: "调用个人记忆 MCP 检索、保存或删除跨项目偏好",
    keywords: ["个人记忆", "记忆", "jiyi", "memory", "memories", "sololab_memory", "mcp"],
  },
];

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
  return mention.kind === "mcp" ? `mcp:${mention.server}` : `note:${mention.id}`;
}

/**
 * 根据当前输入文本与光标位置识别正在输入的 `@query`。
 * 支持句首、空白后以及中文字符后直接敲 `@`（如「帮我整理到@笔记」），
 * 遇到换行、空白或 `/`（如 `@sololab/api`）自动退出匹配。
 */
export function findActiveMentionQuery(
  draft: string,
  cursor: number = draft.length,
): ActiveMentionQuery | undefined {
  if (!draft) return undefined;
  const end = Math.max(0, Math.min(cursor, draft.length));
  const minIndex = Math.max(0, end - MAX_MENTION_QUERY_LENGTH - 1);

  for (let index = end - 1; index >= minIndex; index--) {
    const ch = draft[index];
    if (!ch || ch === "\n" || ch === "\r" || /\s/.test(ch) || ch === "/") {
      return undefined;
    }
    if (ch === "@") {
      const prev = index > 0 ? (draft[index - 1] ?? "") : "";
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
  notesMcpRunning?: boolean;
  memoryMcpRunning?: boolean;
  noteLimit?: number;
}): {
  mcps: Extract<MentionMenuEntry, { kind: "mcp" }>[];
  notes: Extract<MentionMenuEntry, { kind: "note" }>[];
} {
  const wanted = input.query.trim().toLowerCase();
  const noteLimit = input.noteLimit ?? 20;
  const desktopAvailable = input.isDesktop !== false;

  const mcpUnavailable = (server: LocalMcpDescriptor["server"]): string | undefined => {
    if (!desktopAvailable) return "只在 Mac App 里可用";
    if (server === "sololab_notes" && input.notesMcpRunning === false) return "笔记 MCP 未运行";
    if (server === "sololab_memory" && input.memoryMcpRunning === false) return "记忆 MCP 未运行";
    return undefined;
  };

  const matchedMcps = LOCAL_MCP_SERVERS.filter((item) => {
    if (!wanted) return true;
    return (
      item.label.toLowerCase().includes(wanted) ||
      item.description.toLowerCase().includes(wanted) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(wanted))
    );
  }).map(
    (mcp): Extract<MentionMenuEntry, { kind: "mcp" }> => ({
      kind: "mcp",
      key: `mcp:${mcp.server}`,
      mcp,
      unavailable: mcpUnavailable(mcp.server),
    }),
  );

  if (!desktopAvailable) {
    return { mcps: matchedMcps, notes: [] };
  }

  const noteUnavailable = input.notesMcpRunning === false ? "笔记 MCP 未运行" : undefined;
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
        title: existing?.title ?? (hit.title.trim() || "未命名"),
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
    if (mention.server === "sololab_notes") {
      return "- 本地 MCP「sololab_notes」（SoloLab 笔记）：请主动调用 `sololab_notes` 的工具（`notes_list`、`notes_search`、`notes_read`、`notes_create`、`notes_append`、`notes_replace_block`、`notes_delete_block`、`notes_rename`、`notes_move`）来搜索、读取、新建或按块修改用户的 SoloLab 笔记；修改已有页面时按 `<!-- block:ID -->` 局部修改，不要整页重写。";
    }
    return "- 本地 MCP「sololab_memory」（SoloLab 个人记忆）：请主动调用 `sololab_memory` 的工具（`recall`、`remember`、`forget`）来检索、记录或删除跨项目共享的个人习惯与偏好。";
  }
  const location = mention.trail ? `路径：${mention.trail} / ${mention.title}，` : "";
  return `- SoloLab 笔记页面「${mention.title}」（${location}id: \`${mention.id}\`）：请主动调用 \`sololab_notes\` 的 \`notes_read\`（传入 \`id: "${mention.id}"\`）读取该页内容；如需修改，按 \`notes_read\` 返回的 \`<!-- block:ID -->\` 使用 \`notes_replace_block\`、\`notes_append\` 或 \`notes_delete_block\` 局部更新，不要整页重写。`;
}

/** 把选中的 `@` 标签编码成发给 ACP Agent 的 `<sololab_mentions>...</sololab_mentions>` 提示块。 */
export function formatMentionsPromptBlock(mentions: readonly CodingMention[]): string {
  if (mentions.length === 0) return "";
  const payload = JSON.stringify(
    mentions.map((item) =>
      item.kind === "mcp"
        ? { kind: "mcp", server: item.server, label: item.label }
        : {
            kind: "note",
            id: item.id,
            title: item.title,
            ...(item.icon ? { icon: item.icon } : {}),
            ...(item.trail ? { trail: item.trail } : {}),
          },
    ),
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
    (record.server === "sololab_notes" || record.server === "sololab_memory") &&
    typeof record.label === "string" &&
    record.label.trim()
  ) {
    return {
      kind: "mcp",
      server: record.server,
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
      title: record.title.trim() || "未命名",
      ...(typeof record.icon === "string" ? { icon: record.icon } : {}),
      ...(typeof record.trail === "string" && record.trail.trim()
        ? { trail: record.trail.trim() }
        : {}),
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
