import type { AgentTimelineItem, AgentToolCallItem } from "./session-reducer.ts";

export type CodingQuestionOption = {
  label: string;
  description?: string;
  recommended?: boolean;
};

export type CodingQuestion = {
  id: string;
  header?: string;
  question: string;
  options: CodingQuestionOption[];
  multiple: boolean;
  isOther: boolean;
  isSecret: boolean;
};

const QUESTION_TOOL_NAME_RE =
  /^(?:ask_question|ask_user_question|askuserquestion|request_user_input(?:_async)?)$/i;

const QUESTION_TOOL_TITLE_RE =
  /\b(?:ask_question|ask_user_question|AskUserQuestion|request_user_input(?:_async)?)\b/i;

const RECOMMENDED_PREFIX_RE = /^(?:\(Recommended\)|\[Recommended\]|（推荐）|\(推荐\))\s*/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOption(raw: unknown): CodingQuestionOption | undefined {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const recommended = RECOMMENDED_PREFIX_RE.test(trimmed);
    const label = trimmed.replace(RECOMMENDED_PREFIX_RE, "").trim() || trimmed;
    return { label, recommended };
  }
  if (!isRecord(raw)) return undefined;
  const rawLabel =
    typeof raw.label === "string"
      ? raw.label
      : typeof raw.title === "string"
        ? raw.title
        : typeof raw.text === "string"
          ? raw.text
          : "";
  const trimmed = rawLabel.trim();
  if (!trimmed) return undefined;
  const recommended = Boolean(raw.recommended) || RECOMMENDED_PREFIX_RE.test(trimmed);
  const label = trimmed.replace(RECOMMENDED_PREFIX_RE, "").trim() || trimmed;
  const description =
    typeof raw.description === "string" && raw.description.trim()
      ? raw.description.trim()
      : undefined;
  return { label, description, recommended };
}

function parseQuestion(raw: unknown, index: number): CodingQuestion | undefined {
  if (!isRecord(raw)) return undefined;
  const rawQuestion =
    typeof raw.question === "string"
      ? raw.question.trim()
      : typeof raw.title === "string"
        ? raw.title.trim()
        : "";
  const rawHeader = typeof raw.header === "string" ? raw.header.trim() : "";
  if (!rawQuestion && !rawHeader) return undefined;

  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `q-${index + 1}`;
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const seenLabels = new Set<string>();
  const options: CodingQuestionOption[] = [];
  for (const entry of rawOptions) {
    const parsed = parseOption(entry);
    if (!parsed || seenLabels.has(parsed.label)) continue;
    seenLabels.add(parsed.label);
    options.push(parsed);
  }

  const multiple = Boolean(raw.is_multi_select ?? raw.multiSelect ?? raw.multiple);
  const isOther = raw.isOther === undefined ? true : Boolean(raw.isOther);
  const isSecret = Boolean(raw.isSecret);

  return {
    id,
    header: rawHeader || undefined,
    question: rawQuestion || rawHeader,
    options,
    multiple,
    isOther,
    isSecret,
  };
}

/**
 * 从 ACP `tool_call` 中提取结构化提问（适配 Antigravity `ask_question`、
 * Claude Code `AskUserQuestion`、Codex `request_user_input` 等）。
 */
export function extractQuestionsFromToolCall(
  item: Pick<AgentToolCallItem, "name" | "title" | "rawInput">,
): CodingQuestion[] | undefined {
  const name = item.name?.trim() ?? "";
  const title = item.title?.trim() ?? "";
  const matchesTool = QUESTION_TOOL_NAME_RE.test(name) || QUESTION_TOOL_TITLE_RE.test(title);
  if (!matchesTool) return undefined;
  if (!isRecord(item.rawInput) || !Array.isArray(item.rawInput.questions)) {
    return undefined;
  }
  const questions = item.rawInput.questions
    .map((entry, index) => parseQuestion(entry, index))
    .filter((entry): entry is CodingQuestion => entry !== undefined);
  return questions.length > 0 ? questions : undefined;
}

function normalizeForComparison(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 判断一条紧跟在 `ask_question` 工具调用后面的 `agentMessage` 是否只是底层 CLI
 * 自动拼出来的纯文本回退列表（如 `agy acp` 实时流式推送的 `- [1] (Recommended) ...`）。
 * 只有当正文中包含全部问题且去掉问题与选项后没有实质额外说明时，才判定为重复回退文本。
 */
export function isFallbackQuestionMessage(
  text: string,
  questions: readonly CodingQuestion[],
): boolean {
  if (!questions.length || !text.trim()) return false;
  let remaining = normalizeForComparison(text);

  for (const q of questions) {
    const qText = normalizeForComparison(q.question);
    if (!qText || !remaining.includes(qText)) return false;
    remaining = remaining.replace(qText, " ");
    if (q.header) {
      const hText = normalizeForComparison(q.header);
      if (hText) remaining = remaining.replace(hText, " ");
    }
    for (const opt of q.options) {
      const optText = normalizeForComparison(opt.label);
      if (optText) remaining = remaining.replace(optText, " ");
      if (opt.description) {
        const descText = normalizeForComparison(opt.description);
        if (descText) remaining = remaining.replace(descText, " ");
      }
    }
  }

  // 清除列表符号、编号标记（[1] / 1.）、推荐前缀与纯标点空白。
  const cleaned = remaining
    .replace(/(?:\(Recommended\)|\[Recommended\]|（推荐）|\(推荐\))/gi, " ")
    .replace(/\[\d+\]/g, " ")
    .replace(/(?:^|\s)(?:[-*•]|\d+[.)、])\s*/g, " ")
    .replace(/[\s:：;；,.，。?？!！\-—–()（）[\]【】]/g, "");

  return cleaned.length === 0;
}

/**
 * 找出当前轮次里仍可回答的最后一个提问工具调用 ID。
 * 只有最新一轮、尚未结束回答，且提问之后没有新的用户消息、工具执行、思考或实质回复时，才返回可交互 ID。
 */
export function findOpenQuestionId(
  items: readonly AgentTimelineItem[],
  answerable: boolean,
): string | undefined {
  if (!answerable) return undefined;
  const trailingMessages: string[] = [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!item) continue;
    if (item.type === "agentMessage") {
      if (item.blocks.some((block) => block.type !== "text")) return undefined;
      if (item.text.trim()) trailingMessages.push(item.text);
      continue;
    }
    if (item.type === "thought") {
      if (item.text.trim()) return undefined;
      continue;
    }
    if (item.type === "plan") {
      if (item.entries.length > 0) return undefined;
      continue;
    }
    if (item.type === "toolCall") {
      const questions = extractQuestionsFromToolCall(item);
      if (!questions?.length) return undefined;
      if (trailingMessages.some((text) => !isFallbackQuestionMessage(text, questions))) {
        return undefined;
      }
      return item.id;
    }
    return undefined;
  }
  return undefined;
}

/** 把用户的问卷选择格式化成可读文本，作为下一条消息发回给 Agent。 */
export function formatQuestionAnswers(
  questions: readonly CodingQuestion[],
  answers: Record<string, readonly string[]>,
): string {
  return questions
    .map((q) => {
      const selected = (answers[q.id] ?? []).map((value) => value.trim()).filter(Boolean);
      const heading = q.header ? `${q.header}：${q.question}` : q.question;
      return `${heading}\n${selected.join("、")}`;
    })
    .join("\n\n");
}

/**
 * 从用户后续发送的回复文本（由 formatQuestionAnswers 生成）中反解析各题对应的回答，
 * 让历史会话里的已提交问卷卡片也能展示「问题 + 已选答案」。
 */
export function parseQuestionAnswersFromText(
  questions: readonly CodingQuestion[],
  text: string | undefined,
): Record<string, string[]> | undefined {
  if (!questions.length || !text?.trim()) return undefined;
  const normalized = text.replace(/\r\n/g, "\n").trim();
  const headings = questions.map((q) => ({
    id: q.id,
    candidates: q.header
      ? [`${q.header}：${q.question}`, `${q.header}: ${q.question}`, q.question]
      : [q.question],
  }));

  const matches: { id: string; start: number; bodyStart: number }[] = [];
  let cursor = 0;
  for (const entry of headings) {
    let foundIndex = -1;
    let matchedHeading = "";
    for (const candidate of entry.candidates) {
      const idx = normalized.indexOf(candidate, cursor);
      if (idx !== -1 && (foundIndex === -1 || idx < foundIndex)) {
        foundIndex = idx;
        matchedHeading = candidate;
      }
    }
    if (foundIndex === -1) return undefined;
    // 题目后面必须紧跟换行与答案正文，避免误把普通讨论文本认成问卷提交。
    const afterHeading = foundIndex + matchedHeading.length;
    if (normalized[afterHeading] !== "\n") return undefined;
    matches.push({ id: entry.id, start: foundIndex, bodyStart: afterHeading + 1 });
    cursor = afterHeading + 1;
  }

  const result: Record<string, string[]> = {};
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    if (!current) continue;
    const next = matches[i + 1];
    const rawAnswer = normalized.slice(current.bodyStart, next ? next.start : undefined).trim();
    if (!rawAnswer) return undefined;
    result[current.id] = [rawAnswer];
  }
  return Object.keys(result).length > 0 ? result : undefined;
}
