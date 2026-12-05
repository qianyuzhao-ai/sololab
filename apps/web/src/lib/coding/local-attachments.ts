/**
 * Coding 输入框本地文件/文件夹附件的提示词拼装与时间线还原。
 *
 * 设计要点：
 * - 发送非图片（或 Agent 不支持图片输入时的图片）本地文件/文件夹时，
 *   用 `<sololab_attachments>...</sololab_attachments>` 包装结构化元数据与可读路径列表；
 * - 对话时间线与 `session/load` 历史重放时自动剥离标签块，还原成与输入框一致的附件预览卡片；
 * - 同时兼容旧版纯文本格式 `本地文件和文件夹：\n"/abs/path"`，让历史消息也能展示预览卡片。
 */
import type { AttachmentKind } from "@sololab/desktop/api";

export type LocalAttachmentRef = {
  path: string;
  name: string;
  kind: AttachmentKind;
};

export const ATTACHMENTS_TAG_OPEN = "<sololab_attachments>";
export const ATTACHMENTS_TAG_CLOSE = "</sololab_attachments>";

const COMPLETE_ATTACHMENTS_BLOCK_RE =
  /\n*<sololab_attachments>\s*([\s\S]*?)\s*<\/sololab_attachments>\n*/g;
const TRAILING_UNCLOSED_ATTACHMENTS_RE = /\n*<sololab_attachments>[\s\S]*$/;
const LEGACY_ATTACHMENTS_BLOCK_RE =
  /(?:\r?\n)?本地文件和文件夹：\r?\n((?:"(?:[^"\\\r\n]|\\.)+"(?:\r?\n|$))+)/g;

function attachmentBasename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const name = trimmed.split(/[\\/]/).at(-1)?.trim();
  return name || path;
}

function isAttachmentKind(value: unknown): value is AttachmentKind {
  return value === "file" || value === "folder" || value === "image";
}

function isLikelyLocalPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return trimmed.startsWith("/") || trimmed.startsWith("~/") || /^[A-Za-z]:[\\/]/.test(trimmed);
}

function parseSingleLocalAttachment(raw: unknown): LocalAttachmentRef | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.path !== "string" || !record.path.trim()) return null;
  const path = record.path.trim();
  const name =
    typeof record.name === "string" && record.name.trim()
      ? record.name.trim()
      : attachmentBasename(path);
  const kind: AttachmentKind = isAttachmentKind(record.kind) ? record.kind : "file";
  return { path, name, kind };
}

function parseLegacyQuotedPaths(blockBody: string): LocalAttachmentRef[] | null {
  const lines = blockBody
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const items: LocalAttachmentRef[] = [];
  for (const line of lines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return null;
    }
    if (typeof parsed !== "string" || !isLikelyLocalPath(parsed)) {
      return null;
    }
    const path = parsed.trim();
    items.push({
      path,
      name: attachmentBasename(path),
      kind: "file",
    });
  }
  return items;
}

/** 把本地文件/文件夹附件编码成发给 ACP Agent 的 `<sololab_attachments>...</sololab_attachments>` 块。 */
export function formatLocalAttachmentsPromptBlock(
  attachments: readonly LocalAttachmentRef[],
): string {
  if (attachments.length === 0) return "";
  const payload = JSON.stringify(
    attachments.map(({ path, name, kind }) => ({
      path,
      name: name.trim() || attachmentBasename(path),
      kind,
    })),
  );
  const pathLines = attachments.map(({ path }) => JSON.stringify(path)).join("\n");
  return `${ATTACHMENTS_TAG_OPEN}\n${payload}\n---\n本地文件和文件夹：\n${pathLines}\n${ATTACHMENTS_TAG_CLOSE}`;
}

/** 从用户消息文本里提取本地文件/文件夹附件元数据（同时兼容新标签与旧纯文本格式）。 */
export function extractLocalAttachments(text: string): LocalAttachmentRef[] {
  if (!text) return [];
  const collected: LocalAttachmentRef[] = [];
  const seen = new Set<string>();
  const add = (item: LocalAttachmentRef) => {
    if (seen.has(item.path)) return;
    seen.add(item.path);
    collected.push(item);
  };

  let remaining = text;
  if (text.includes(ATTACHMENTS_TAG_OPEN)) {
    for (const match of text.matchAll(COMPLETE_ATTACHMENTS_BLOCK_RE)) {
      const inner = match[1] ?? "";
      const jsonLine = inner.split(/\r?\n---\r?\n/)[0]?.trim();
      if (!jsonLine) continue;
      try {
        const parsed: unknown = JSON.parse(jsonLine);
        if (!Array.isArray(parsed)) continue;
        for (const entry of parsed) {
          const item = parseSingleLocalAttachment(entry);
          if (item) add(item);
        }
      } catch {
        // 忽略损坏片段，保证消息正文正常渲染。
      }
    }
    remaining = text
      .replace(COMPLETE_ATTACHMENTS_BLOCK_RE, "\n")
      .replace(TRAILING_UNCLOSED_ATTACHMENTS_RE, "");
  }

  if (remaining.includes("本地文件和文件夹：")) {
    for (const match of remaining.matchAll(LEGACY_ATTACHMENTS_BLOCK_RE)) {
      const items = parseLegacyQuotedPaths(match[1] ?? "");
      if (!items) continue;
      for (const item of items) add(item);
    }
  }

  return collected;
}

/** 从用户消息展示文本中剥离 `<sololab_attachments>` 以及旧版 `本地文件和文件夹：` 路径列表。 */
export function stripLocalAttachmentsText(text: string): string {
  if (!text) return text;
  let result = text;
  let changed = false;

  if (result.includes(ATTACHMENTS_TAG_OPEN)) {
    result = result
      .replace(COMPLETE_ATTACHMENTS_BLOCK_RE, "\n")
      .replace(TRAILING_UNCLOSED_ATTACHMENTS_RE, "");
    changed = true;
  }

  if (result.includes("本地文件和文件夹：")) {
    result = result.replace(LEGACY_ATTACHMENTS_BLOCK_RE, (full, body: string) => {
      if (!parseLegacyQuotedPaths(body)) return full;
      changed = true;
      return "\n";
    });
  }

  if (!changed) return text;
  return result.replace(/\n{3,}/g, "\n\n").trim();
}
