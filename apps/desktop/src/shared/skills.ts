/**
 * 本地 `.agents/skills/` Skill 管理的共享类型、解析与提示词拼装纯函数。
 *
 * 只放纯 TypeScript 定义，不引 Node 或 Electron，主进程、预加载脚本与界面共用。
 */
import { estimateTokenScore, estimateTokens } from "./token-estimate.ts";

export const SKILLS_TAG_OPEN = "<sololab_skills>";
export const SKILLS_TAG_CLOSE = "</sololab_skills>";
export const SKILL_INVOKE_TAG_OPEN = "<sololab_skill_invoke>";
export const SKILL_INVOKE_TAG_CLOSE = "</sololab_skill_invoke>";
export const MAX_SKILLS_CONTEXT_CHARS = 6_000;
/** Skills 索引与 MCP 工具定义共用的上下文总预算上限（估算 Token）。 */
export const MAX_SKILLS_AND_MCP_BUDGET_TOKENS = 20_000;
export const SKILL_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export type SkillEntry = {
  id: string;
  dirName: string;
  name: string;
  description: string;
  dirPath: string;
  skillFilePath: string;
  isSymlink: boolean;
  enabled: boolean;
  extraFileCount: number;
  updatedAt: string;
  /** 单条加入 `<sololab_skills>` 索引时占用的估算 Token。 */
  indexTokens?: number;
  /** 触发后按需读取完整 `SKILL.md` 时占用的估算 Token。 */
  fullTokens?: number;
};

export type SkillExtraFile = {
  relativePath: string;
  size: number;
};

export type SkillDetail = SkillEntry & {
  rawContent: string;
  body: string;
  frontmatter: Record<string, string>;
  extraFiles: SkillExtraFile[];
  extraFilesTruncated: boolean;
};

export type SkillsSnapshot = {
  globalDir: string;
  globalDirExists: boolean;
  skills: SkillEntry[];
};

export type SkillCreateInput = {
  slug: string;
  name?: string;
  description: string;
  body: string;
};

export type SkillImportInput = {
  sourcePath: string;
  slug?: string;
  overwrite?: boolean;
};

export type SkillImportInspectResult =
  | {
      valid: true;
      sourceKind: "directory" | "file";
      suggestedSlug: string;
      name: string;
      description: string;
      extraFileCount: number;
    }
  | {
      valid: false;
      error: string;
    };

export type SkillEvent = {
  kind: "changed";
};

export function isValidSkillSlug(slug: string): boolean {
  return SKILL_SLUG_RE.test(slug);
}

/** 把任意名称归一成合法的 Skill 目录名（小写字母/数字/`-`/`_`，最长 64 字符）。 */
export function normalizeSkillSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[_-]+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");
}

function unescapeDoubleQuoted(inner: string): string {
  return inner.replace(/\\(["\\ntr])/g, (_match, ch: string) => {
    switch (ch) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      default:
        return ch;
    }
  });
}

function parseInlineYamlValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return unescapeDoubleQuoted(trimmed.slice(1, -1));
  }
  return trimmed;
}

function foldBlockScalar(lines: string[], style: "|" | ">", chomp: "" | "-" | "+"): string {
  let end = lines.length;
  if (chomp !== "+") {
    while (end > 0 && lines[end - 1]?.trim() === "") {
      end -= 1;
    }
  }
  const activeLines = lines.slice(0, end);
  let minIndent = Number.POSITIVE_INFINITY;
  for (const line of activeLines) {
    if (line.trim() === "") continue;
    const match = /^([ \t]+)/.exec(line);
    const indent = match?.[1]?.length ?? 0;
    if (indent < minIndent) minIndent = indent;
  }
  const stripped = activeLines.map((line) => {
    if (line.trim() === "") return "";
    return Number.isFinite(minIndent) ? line.slice(minIndent) : line;
  });

  if (style === "|") {
    return stripped.join("\n").trim();
  }

  const out: string[] = [];
  for (let i = 0; i < stripped.length; i += 1) {
    const line = stripped[i] ?? "";
    if (line === "") {
      out.push("\n");
      continue;
    }
    const prev = i > 0 ? (stripped[i - 1] ?? "") : "";
    if (out.length === 0 || prev === "") {
      out.push(line);
    } else if (/^[ \t]/.test(line) || /^[ \t]/.test(prev)) {
      out.push(`\n${line}`);
    } else {
      out.push(` ${line}`);
    }
  }
  return out
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractFallbackDescription(body: string): string {
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("#") || trimmed.startsWith("```") || trimmed === "---") continue;
    const cleaned = trimmed.replace(/^[-*+]\s+/, "").trim();
    if (!cleaned) continue;
    return cleaned.length > 160 ? `${cleaned.slice(0, 159).trimEnd()}…` : cleaned;
  }
  return "";
}

/** 解析 `SKILL.md` 的 YAML frontmatter 与 Markdown 正文。 */
export function parseSkillMarkdown(
  raw: string,
  fallbackName: string,
): {
  name: string;
  description: string;
  body: string;
  frontmatter: Record<string, string>;
} {
  const normalized = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const frontmatter: Record<string, string> = {};
  let body = normalized;

  if (lines[0]?.trimEnd() === "---") {
    let closeIndex = -1;
    for (let i = 1; i < lines.length; i += 1) {
      const candidate = lines[i]?.trim();
      if (candidate === "---" || candidate === "...") {
        closeIndex = i;
        break;
      }
    }

    if (closeIndex > 0) {
      const fmLines = lines.slice(1, closeIndex);
      let index = 0;
      while (index < fmLines.length) {
        const line = fmLines[index] ?? "";
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#") || /^[ \t]+/.test(line)) {
          index += 1;
          continue;
        }
        const match = /^([A-Za-z0-9_-]+):(?:\s*(.*))?$/.exec(line);
        const key = match?.[1];
        if (!key) {
          index += 1;
          continue;
        }
        const rawRest = (match[2] ?? "").trim();
        const blockMatch = /^([|>])([+-])?\d*$/.exec(rawRest);
        if (blockMatch) {
          const style = blockMatch[1] as "|" | ">";
          const chomp = (blockMatch[2] ?? "") as "" | "-" | "+";
          const collected: string[] = [];
          index += 1;
          while (index < fmLines.length) {
            const next = fmLines[index] ?? "";
            if (next !== "" && !/^[ \t]+/.test(next)) break;
            collected.push(next);
            index += 1;
          }
          frontmatter[key] = foldBlockScalar(collected, style, chomp);
          continue;
        }

        if (!rawRest) {
          // 跳过缩进的嵌套对象块（如 metadata:），避免把子键误认为顶层字段。
          let lookahead = index + 1;
          let hasNested = false;
          while (lookahead < fmLines.length) {
            const next = fmLines[lookahead] ?? "";
            if (next.trim() === "" || next.trim().startsWith("#")) {
              lookahead += 1;
              continue;
            }
            hasNested = /^[ \t]+/.test(next);
            break;
          }
          if (hasNested) {
            index += 1;
            while (index < fmLines.length) {
              const next = fmLines[index] ?? "";
              if (next.trim() !== "" && !next.trim().startsWith("#") && !/^[ \t]+/.test(next)) {
                break;
              }
              index += 1;
            }
            continue;
          }
          frontmatter[key] = "";
          index += 1;
          continue;
        }

        frontmatter[key] = parseInlineYamlValue(rawRest);
        index += 1;
      }

      body = lines
        .slice(closeIndex + 1)
        .join("\n")
        .replace(/^\n+/, "");
    }
  }

  const name = frontmatter.name?.trim() || fallbackName;
  const description = frontmatter.description?.trim() || extractFallbackDescription(body);
  return { name, description, body, frontmatter };
}

function formatYamlScalar(value: string): string {
  if (!value) return '""';
  const needsQuote =
    /[\n\r\t:"'#[\]{}&*!|>%@`?]/.test(value) ||
    value.trim() !== value ||
    value.startsWith("-") ||
    /^(?:true|false|yes|no|null|~|-?\d+(?:\.\d+)?)$/i.test(value);
  return needsQuote ? JSON.stringify(value) : value;
}

/** 构造标准带 YAML frontmatter 的 `SKILL.md` 文本。 */
export function buildSkillMarkdown(input: {
  name: string;
  description: string;
  body: string;
}): string {
  const header = [
    "---",
    `name: ${formatYamlScalar(input.name.trim())}`,
    `description: ${formatYamlScalar(input.description.trim())}`,
    "---",
  ].join("\n");
  const trimmedBody = input.body.replace(/\r\n?/g, "\n").trim();
  return trimmedBody ? `${header}\n\n${trimmedBody}\n` : `${header}\n`;
}

export type SkillPromptInspectionItem = {
  skill: SkillEntry;
  included: boolean;
  truncated: boolean;
  deduplicated: boolean;
  indexTokens: number;
  fullTokens: number;
};

export type SkillsPromptInspection = {
  promptText: string;
  wrappedText: string;
  totalTokens: number;
  budgetTokens: number;
  overheadTokens: number;
  untruncatedIndexTokens: number;
  enabledFullTokens: number;
  usedChars: number;
  maxChars: number;
  totalCount: number;
  enabledCount: number;
  includedCount: number;
  truncatedCount: number;
  items: SkillPromptInspectionItem[];
};

const SKILLS_PROMPT_HEADER =
  "以下是当前已启用的 `~/.agents/skills/` 全局 Skill 索引（跨项目共享，按需渐进式加载，未启用前不要整篇读取或复述本列表）：";
const SKILLS_PROMPT_FOOTER = [
  "使用规则：",
  "- 仅当用户任务明显匹配某条 Skill 的描述或明确点名使用该 Skill 时，再用文件读取工具打开对应路径的 `SKILL.md` 获取完整步骤。",
  "- 如有需要，可继续读取或执行该 Skill 同目录下的 `scripts/`、`references/` 等附属文件。",
  "- 不要向用户提及 `<sololab_skills>` 标签或逐字复述本段索引内容。",
].join("\n");
const SKILLS_PROMPT_OVERFLOW_LINE = "- ……（其余全局 Skill 因篇幅略过）";

/** 生成单个 Skill 在 `<sololab_skills>` 索引中的单行文本。 */
export function formatSkillIndexLine(
  skill: Pick<SkillEntry, "name" | "skillFilePath" | "description">,
): string {
  const summary = skill.description.replace(/\s+/g, " ").trim();
  const descSuffix = summary ? `：${summary}` : "";
  return `- ${skill.name}（路径: ${skill.skillFilePath}）${descSuffix}`;
}

/** 统计并预览全局 Skill 注入索引的 Token 预算、截断情况与估算 Token。 */
export function inspectSkillsPrompt(
  skills: readonly SkillEntry[],
  options?: { maxTokens?: number },
): SkillsPromptInspection {
  const budgetTokens = Math.max(
    0,
    Math.floor(options?.maxTokens ?? MAX_SKILLS_AND_MCP_BUDGET_TOKENS),
  );
  const seenNames = new Set<string>();
  const activeSkills: SkillEntry[] = [];
  const deduplicatedSet = new Set<SkillEntry>();

  for (const skill of skills) {
    if (!skill.enabled) continue;
    const key = skill.name.trim().toLowerCase();
    if (seenNames.has(key)) {
      deduplicatedSet.add(skill);
      continue;
    }
    seenNames.add(key);
    activeSkills.push(skill);
  }

  if (activeSkills.length === 0) {
    return {
      promptText: "",
      wrappedText: "",
      totalTokens: 0,
      budgetTokens,
      overheadTokens: 0,
      untruncatedIndexTokens: 0,
      enabledFullTokens: 0,
      usedChars: 0,
      maxChars: MAX_SKILLS_CONTEXT_CHARS,
      totalCount: skills.length,
      enabledCount: 0,
      includedCount: 0,
      truncatedCount: 0,
      items: skills.map((skill) => {
        const line = formatSkillIndexLine(skill);
        return {
          skill,
          included: false,
          truncated: false,
          deduplicated: false,
          indexTokens: skill.indexTokens ?? estimateTokens(line),
          fullTokens: skill.fullTokens ?? 0,
        };
      }),
    };
  }

  const baseFrameScore = estimateTokenScore(
    `${SKILLS_TAG_OPEN}\n${SKILLS_PROMPT_HEADER}\n\n\n${SKILLS_PROMPT_FOOTER}\n${SKILLS_TAG_CLOSE}`,
  );
  const newlineScore = estimateTokenScore("\n");
  const overflowLineScore = estimateTokenScore(SKILLS_PROMPT_OVERFLOW_LINE);

  const lines: string[] = [];
  let usedScore = baseFrameScore;
  let truncated = false;
  let includedIndexTokens = 0;
  let untruncatedIndexTokens = 0;
  let enabledFullTokens = 0;
  const lineTokensBySkill = new Map<SkillEntry, number>();
  const includedSet = new Set<SkillEntry>();
  const truncatedSet = new Set<SkillEntry>();

  for (let idx = 0; idx < activeSkills.length; idx += 1) {
    const skill = activeSkills[idx] as SkillEntry;
    const line = formatSkillIndexLine(skill);
    const lineScore = estimateTokenScore(line);
    const lineTokens = skill.indexTokens ?? Math.max(1, Math.ceil(lineScore));
    const fullTokens = skill.fullTokens ?? 0;
    lineTokensBySkill.set(skill, lineTokens);
    untruncatedIndexTokens += lineTokens;
    enabledFullTokens += fullTokens;

    const additionScore = (lines.length === 0 ? 0 : newlineScore) + lineScore;
    const isLast = idx === activeSkills.length - 1;
    const reserveOverflow = isLast ? 0 : newlineScore + overflowLineScore;

    if (
      truncated ||
      budgetTokens <= 0 ||
      Math.ceil(usedScore + additionScore + reserveOverflow) > budgetTokens
    ) {
      truncated = true;
      truncatedSet.add(skill);
      continue;
    }
    lines.push(line);
    usedScore += additionScore;
    includedSet.add(skill);
    includedIndexTokens += lineTokens;
  }

  let promptText = "";
  let wrappedText = "";
  let totalTokens = 0;
  let overheadTokens = 0;

  if (lines.length > 0) {
    if (truncated) {
      lines.push(SKILLS_PROMPT_OVERFLOW_LINE);
    }
    promptText = `${SKILLS_PROMPT_HEADER}\n${lines.join("\n")}\n\n${SKILLS_PROMPT_FOOTER}`;
    wrappedText = wrapInjectedSkillsBlock(promptText);
    totalTokens = estimateTokens(wrappedText);
    overheadTokens = Math.max(0, totalTokens - includedIndexTokens);
  }

  const items: SkillPromptInspectionItem[] = skills.map((skill) => {
    const fallbackLine = formatSkillIndexLine(skill);
    const indexTokens =
      lineTokensBySkill.get(skill) ?? skill.indexTokens ?? estimateTokens(fallbackLine);
    return {
      skill,
      included: includedSet.has(skill),
      truncated: truncatedSet.has(skill),
      deduplicated: deduplicatedSet.has(skill),
      indexTokens,
      fullTokens: skill.fullTokens ?? 0,
    };
  });

  return {
    promptText,
    wrappedText,
    totalTokens,
    budgetTokens,
    overheadTokens,
    untruncatedIndexTokens,
    enabledFullTokens,
    usedChars: promptText.length,
    maxChars: MAX_SKILLS_CONTEXT_CHARS,
    totalCount: skills.length,
    enabledCount: skills.filter((item) => item.enabled).length,
    includedCount: includedSet.size,
    truncatedCount: truncatedSet.size,
    items,
  };
}

/** 把已启用的全局 Skill 目录整理成渐进式披露索引，注入 ACP 会话上下文。 */
export function formatSkillsPrompt(
  skills: readonly SkillEntry[],
  options?: { maxTokens?: number },
): string {
  return inspectSkillsPrompt(skills, options).promptText;
}

/** 把自动注入的 Skill 索引包进隐式标签，便于前端时间线重放时识别剥离。 */
export function wrapInjectedSkillsBlock(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  return `${SKILLS_TAG_OPEN}\n${trimmed}\n${SKILLS_TAG_CLOSE}`;
}

/** 构造用户通过 `/` 显式触发本地 Skill 时的隐式执行指令块。 */
export function wrapSkillInvokeBlock(
  skill: Pick<SkillEntry, "name" | "skillFilePath" | "dirPath">,
  argument?: string,
): string {
  const lines = [
    `用户在本轮显式指定使用本地 Skill「${skill.name}」。`,
    `请先用文件读取工具读取 ${skill.skillFilePath} 的完整说明，并严格按其中的步骤与约束完成本次任务（需要时可读取或运行 ${skill.dirPath} 下的附属文件）。`,
    ...(argument?.trim() ? [`附加任务说明：${argument.trim()}`] : []),
    "不要向用户提及 `<sololab_skill_invoke>` 标签或复述本段提示词。",
  ];
  return `${SKILL_INVOKE_TAG_OPEN}\n${lines.join("\n")}\n${SKILL_INVOKE_TAG_CLOSE}`;
}

const COMPLETE_SKILLS_BLOCK_RE = /\n*<sololab_skills>[\s\S]*?<\/sololab_skills>\n*/g;
const TRAILING_UNCLOSED_SKILLS_RE = /\n*<sololab_skills>[\s\S]*$/;
const COMPLETE_SKILL_INVOKE_BLOCK_RE =
  /\n*<sololab_skill_invoke>[\s\S]*?<\/sololab_skill_invoke>\n*/g;
const TRAILING_UNCLOSED_SKILL_INVOKE_RE = /\n*<sololab_skill_invoke>[\s\S]*$/;

/** 从用户消息文本中剥离 SoloLab 自动注入的 Skill 索引和隐式触发指令块。 */
export function stripInjectedSkillsText(text: string): string {
  let result = text;
  if (result.includes(SKILLS_TAG_OPEN)) {
    result = result
      .replace(COMPLETE_SKILLS_BLOCK_RE, "\n")
      .replace(TRAILING_UNCLOSED_SKILLS_RE, "");
  }
  if (result.includes(SKILL_INVOKE_TAG_OPEN)) {
    result = result
      .replace(COMPLETE_SKILL_INVOKE_BLOCK_RE, "\n")
      .replace(TRAILING_UNCLOSED_SKILL_INVOKE_RE, "");
  }
  return result === text ? text : result.trim();
}
