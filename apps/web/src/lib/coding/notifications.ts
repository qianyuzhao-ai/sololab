/**
 * Coding 工作台桌面通知的触发判断与文案整理。
 *
 * 这里只放纯逻辑，不直接调用 Electron，方便单元测试覆盖所有状态组合。
 */
import {
  type DesktopNotificationInput,
  type PendingPermission,
  stripInjectedMemoryText,
  stripInjectedSkillsText,
  type ToolKind,
} from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";
import { stripInjectedMentionsText } from "./agent-mentions.ts";
import { stripLocalAttachmentsText } from "./local-attachments.ts";
import { extractQuestionsFromToolCall, findOpenQuestionId } from "./question.ts";
import type { AgentTurn } from "./session-reducer.ts";

export type CodingUiViewState = {
  pathname: string;
  activeSessionId?: string;
  visibleSessionIds?: ReadonlySet<string>;
  rightExpanded: boolean;
};

const MAX_NOTIFICATION_BODY_CHARS = 120;
const CANCELLED_ERROR_RE = /\bcancell?ed\b|aborted|已取消|已停止/i;

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

/** 只有主窗口在 Coding 页、没被右侧全屏盖住且目标会话正显示在任一聊天窗格时，才算用户在当前对话框。 */
export function isSessionVisibleInUi(sessionId: string, view: CodingUiViewState): boolean {
  if (!sessionId || view.pathname !== "/" || view.rightExpanded) return false;
  if (view.visibleSessionIds) return view.visibleSessionIds.has(sessionId);
  return view.activeSessionId === sessionId;
}

/** 识别用户主动取消/插话打断导致的错误，避免误发「任务出错」通知。 */
export function isCancelledPromptError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object") {
    const candidate = error as { name?: unknown; code?: unknown; message?: unknown };
    if (candidate.code === -32800 || candidate.name === "AbortError") return true;
    if (typeof candidate.message === "string" && CANCELLED_ERROR_RE.test(candidate.message)) {
      return true;
    }
  }
  if (typeof error === "string" && CANCELLED_ERROR_RE.test(error)) return true;
  return false;
}

/** 把 Agent 回复的 Markdown 正文压成适合系统通知展示的单行摘要。 */
export function summarizeMarkdownForNotification(text: string, maxLength = 100): string {
  if (!text) return "";
  let cleaned = stripLocalAttachmentsText(
    stripInjectedMentionsText(stripInjectedSkillsText(stripInjectedMemoryText(text))),
  );
  cleaned = cleaned
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ` ${t("coding.notify.codePlaceholder")} `)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_match, alt: string) =>
      alt.trim()
        ? t("coding.notify.imageWithAlt", { alt: alt.trim() })
        : t("coding.notify.imagePlaceholder"),
    )
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/\*\*|__|~~|\*/g, "")
    .replace(/(^|\s)_([^_]+)_(?=\s|$|[.,!?;:，。！？；：])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return truncateText(cleaned, maxLength);
}

function permissionTitle(kind: ToolKind | null | undefined): string {
  switch (kind) {
    case "execute":
      return t("coding.notify.permission.execute");
    case "edit":
    case "delete":
    case "move":
      return t("coding.notify.permission.edit");
    case "fetch":
      return t("coding.notify.permission.fetch");
    case "read":
    case "search":
      return t("coding.notify.permission.read");
    default:
      return t("coding.notify.permission.default");
  }
}

function extractPermissionInputPreview(rawInput: unknown, meta?: unknown): string | undefined {
  let effective = rawInput;
  if (
    effective == null &&
    meta &&
    typeof meta === "object" &&
    !Array.isArray(meta) &&
    "x.ai/tool" in meta
  ) {
    const xaiTool = (meta as Record<string, unknown>)["x.ai/tool"];
    if (xaiTool && typeof xaiTool === "object" && !Array.isArray(xaiTool)) {
      effective = (xaiTool as Record<string, unknown>).input;
    }
  }
  if (effective == null) return undefined;
  if (typeof effective === "string") {
    const collapsed = effective.replace(/\s+/g, " ").trim();
    return collapsed || undefined;
  }
  if (typeof effective === "object" && !Array.isArray(effective)) {
    const record = effective as Record<string, unknown>;
    for (const key of ["command", "CommandLine", "file_path", "path", "url"] as const) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) {
        return value.replace(/\s+/g, " ").trim();
      }
    }
  }
  return undefined;
}

export function buildPermissionNotification(input: {
  permission: PendingPermission;
  sessionTitle: string;
  isSessionActiveInUi: boolean;
  silent: boolean;
}): DesktopNotificationInput {
  const { permission } = input;
  const { toolCall } = permission;
  const subtitle = input.sessionTitle.trim() || t("coding.notify.defaultSubtitle");
  const toolTitle = toolCall.title?.trim() || toolCall.name?.trim() || "";
  const inputPreview = extractPermissionInputPreview(toolCall.rawInput, toolCall._meta);
  const firstLocation = toolCall.locations?.[0];
  const locationPreview = firstLocation?.path
    ? firstLocation.line
      ? `${firstLocation.path}:${firstLocation.line}`
      : firstLocation.path
    : undefined;
  const detail = inputPreview ?? locationPreview;

  let rawBody = "";
  if (detail && toolTitle && toolTitle !== detail && !detail.includes(toolTitle)) {
    rawBody = t("coding.notify.pair", { title: toolTitle, detail });
  } else {
    rawBody = detail || toolTitle || t("coding.notify.permission.fallbackBody");
  }

  return {
    kind: "permission",
    tag: `perm:${permission.requestId}`,
    title: permissionTitle(toolCall.kind),
    subtitle,
    body: truncateText(rawBody.replace(/\s+/g, " ").trim(), MAX_NOTIFICATION_BODY_CHARS),
    sessionId: permission.sessionId,
    isSessionActiveInUi: input.isSessionActiveInUi,
    silent: input.silent,
    oncePerTag: true,
  };
}

export function buildTurnNotification(input: {
  sessionId: string;
  sessionTitle: string;
  turn: AgentTurn;
  outcome: "completed" | "failed";
  error?: string;
  isAuthRequired?: boolean;
  isSessionActiveInUi: boolean;
  silent: boolean;
}): DesktopNotificationInput | null {
  if (input.turn.status === "cancelled") return null;

  const subtitle = input.sessionTitle.trim() || t("coding.notify.defaultSubtitle");
  const tag = `session:${input.sessionId}`;

  if (input.outcome === "completed") {
    const openQuestionId = findOpenQuestionId(input.turn.items, true);
    if (openQuestionId) {
      const questionItem = input.turn.items.find(
        (item) => item.type === "toolCall" && item.id === openQuestionId,
      );
      const questions =
        questionItem?.type === "toolCall" ? extractQuestionsFromToolCall(questionItem) : undefined;
      const first = questions?.[0];
      if (questions && first) {
        const base = first.header
          ? t("coding.notify.pair", { title: first.header, detail: first.question })
          : first.question;
        const body =
          questions.length > 1
            ? t("coding.notify.decision.multi", { base, count: questions.length })
            : base;
        return {
          kind: "decision",
          tag,
          title: t("coding.notify.decision.title"),
          subtitle,
          body:
            truncateText(body.replace(/\s+/g, " ").trim(), MAX_NOTIFICATION_BODY_CHARS) ||
            t("coding.notify.decision.fallbackBody"),
          sessionId: input.sessionId,
          isSessionActiveInUi: input.isSessionActiveInUi,
          silent: input.silent,
        };
      }
    }
  }

  if (input.outcome === "failed") {
    const rawError = (input.error ?? input.turn.error ?? "").replace(/\s+/g, " ").trim();
    return {
      kind: "failed",
      tag,
      title: input.isAuthRequired
        ? t("coding.notify.failed.authTitle")
        : t("coding.notify.failed.title"),
      subtitle,
      body:
        truncateText(rawError, MAX_NOTIFICATION_BODY_CHARS) ||
        t("coding.notify.failed.fallbackBody"),
      sessionId: input.sessionId,
      isSessionActiveInUi: input.isSessionActiveInUi,
      silent: input.silent,
    };
  }

  let summary = "";
  for (let index = input.turn.items.length - 1; index >= 0; index -= 1) {
    const item = input.turn.items[index];
    if (item?.type !== "agentMessage" || !item.text) continue;
    summary = summarizeMarkdownForNotification(item.text, MAX_NOTIFICATION_BODY_CHARS);
    if (summary) break;
  }

  return {
    kind: "completed",
    tag,
    title: t("coding.notify.completed.title"),
    subtitle,
    body: summary || t("coding.notify.completed.fallbackBody"),
    sessionId: input.sessionId,
    isSessionActiveInUi: input.isSessionActiveInUi,
    silent: input.silent,
  };
}
