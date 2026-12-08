import type { AvailableCommand, SkillEntry } from "@sololab/desktop/api";
import { type MessageKey, t } from "../i18n/index.ts";

export type LocalSlashCommandId = "new" | "diff" | "status" | "init";

export type LocalSlashCommand = {
  id: LocalSlashCommandId;
  name: string;
  description: string;
  argument?: { placeholder: string; required: boolean };
  idleOnly?: boolean;
  needsProject?: boolean;
  needsSession?: boolean;
};

export const LOCAL_SLASH_COMMANDS: LocalSlashCommand[] = [
  {
    id: "new",
    name: "new",
    get description() {
      return t("coding.slash.local.new");
    },
  },
  {
    id: "diff",
    name: "diff",
    get description() {
      return t("coding.slash.local.diff");
    },
    needsProject: true,
  },
  {
    id: "status",
    name: "status",
    get description() {
      return t("coding.slash.local.status");
    },
  },
  {
    id: "init",
    name: "init",
    get description() {
      return t("coding.slash.local.init");
    },
    idleOnly: true,
    needsProject: true,
  },
];

const AGENT_COMMAND_NOTE_KEYS: Record<string, MessageKey> = {
  swarm: "coding.slash.agent.swarm",
  plan: "coding.slash.agent.plan",
  goal: "coding.slash.agent.goal",
  compact: "coding.slash.agent.compact",
  teamwork: "coding.slash.agent.teamwork",
  boost: "coding.slash.agent.boost",
  browser: "coding.slash.agent.browser",
  "grill-me": "coding.slash.agent.grillMe",
  learn: "coding.slash.agent.learn",
  schedule: "coding.slash.agent.schedule",
  "deep-research": "coding.slash.agent.deepResearch",
  workflow: "coding.slash.agent.workflow",
  context: "coding.slash.agent.context",
  "session-info": "coding.slash.agent.sessionInfo",
  "always-approve": "coding.slash.agent.alwaysApprove",
};

const CORE_AGENT_COMMANDS = new Set(Object.keys(AGENT_COMMAND_NOTE_KEYS));

export const AGENT_INIT_PROMPT = `请在当前目录生成一份 AGENTS.md，作为这个项目给 AI 编程助手看的协作说明。
先检查当前目录是否已经有 AGENTS.md；如果有，不要覆盖或修改，直接告诉我。
先看项目结构、构建和测试脚本、代码风格配置、最近的提交，再动笔。
内容简短具体，200 到 400 字左右，用 Markdown 标题分节，可以包括：目录结构、构建 / 测试 / 本地开发命令、代码风格和命名规矩、测试规矩、提交和 PR 规矩。和这个项目无关的节就省掉。`;

/** 判断一条 ACP 下发命令是否属于高频核心命令（其余归为 Skills）。 */
export function isCoreAgentCommand(command: AvailableCommand): boolean {
  return CORE_AGENT_COMMANDS.has(command.name.toLowerCase()) || Boolean(command.input?.hint);
}

/** 核心命令优先展示简短一行注释，Skill 保留原有描述。 */
export function formatAgentCommandDescription(command: AvailableCommand): string {
  const key = AGENT_COMMAND_NOTE_KEYS[command.name.toLowerCase()];
  return (key ? t(key) : undefined) ?? command.description;
}

export type ActiveSlashQuery = {
  /** `/` 字符在文本中的下标。 */
  start: number;
  /** 当前光标位置（`/query` 结束下标）。 */
  end: number;
  /** `/` 后面的搜索词（不含 `/`）。 */
  query: string;
  /** 该 `/` 是否位于整条消息最前面（前面没有实际正文或已有标签）。 */
  atStart: boolean;
};

/** 输入框开头敲 / 且只有一行时返回 / 后的文本，否则返回 undefined。 */
export function agentSlashText(draft: string): string | undefined {
  if (!draft.startsWith("/") || draft.includes("\n")) return undefined;
  return draft.slice(1);
}

/**
 * 识别句首或空白后面正在输入的 `/query`，排除 `读/写`、`https://`、`src/foo`、`@sololab/api` 以及已有标签区间。
 */
export function findActiveSlashQuery(
  draft: string,
  cursor: number = draft.length,
  occupiedRanges: readonly { from: number; to: number }[] = [],
): ActiveSlashQuery | undefined {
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
  const minIndex = Math.max(stopBoundary, end - 49);

  for (let index = end - 1; index >= minIndex; index--) {
    const ch = draft[index];
    if (!ch || /\s/.test(ch)) {
      return undefined;
    }
    if (ch === "/") {
      if (index > stopBoundary) {
        const prev = draft[index - 1] ?? "";
        if (!prev || !/\s/.test(prev)) {
          return undefined;
        }
      }
      const atStart =
        draft.slice(0, index).trim().length === 0 &&
        !occupiedRanges.some((range) => range.to <= index);
      return {
        start: index,
        end,
        query: draft.slice(index + 1, end),
        atStart,
      };
    }
  }
  return undefined;
}

export function parseLocalSlash(
  draft: string,
  commands: LocalSlashCommand[] = LOCAL_SLASH_COMMANDS,
): { command: LocalSlashCommand; argument: string } | undefined {
  const text = agentSlashText(draft);
  if (text === undefined) return undefined;
  const normalized = text.replace(/\s+/g, " ").trimStart();
  let best: LocalSlashCommand | undefined;
  for (const command of commands) {
    const matches = normalized === command.name || normalized.startsWith(`${command.name} `);
    if (matches && (!best || command.name.length > best.name.length)) best = command;
  }
  if (!best) return undefined;
  return { command: best, argument: normalized.slice(best.name.length).trim() };
}

function matchAgentCommands(
  commands: readonly AvailableCommand[],
  query: string,
  typingArgument: boolean,
): AvailableCommand[] {
  const token = query.split(" ")[0] ?? "";
  if (typingArgument) {
    return commands.filter((c) => c.name.toLowerCase() === token);
  }
  const prefix = commands.filter((c) => c.name.toLowerCase().startsWith(token));
  const contains = commands.filter(
    (c) =>
      !c.name.toLowerCase().startsWith(token) &&
      (c.name.toLowerCase().includes(token) || c.description.toLowerCase().includes(token)),
  );
  return [...prefix, ...contains];
}

function matchLocalSkills(
  skills: readonly SkillEntry[],
  query: string,
  typingArgument: boolean,
): SkillEntry[] {
  const token = query.split(" ")[0] ?? "";
  if (typingArgument) {
    return skills.filter(
      (s) => s.name.toLowerCase() === token || s.dirName.toLowerCase() === token,
    );
  }
  const prefix = skills.filter(
    (s) => s.name.toLowerCase().startsWith(token) || s.dirName.toLowerCase().startsWith(token),
  );
  const contains = skills.filter(
    (s) =>
      !s.name.toLowerCase().startsWith(token) &&
      !s.dirName.toLowerCase().startsWith(token) &&
      (s.name.toLowerCase().includes(token) ||
        s.dirName.toLowerCase().includes(token) ||
        s.description.toLowerCase().includes(token)),
  );
  return [...prefix, ...contains];
}

export function filterAgentSlashQuery(
  rawQuery: string,
  agentCommands: AvailableCommand[],
  options: {
    localCommands?: LocalSlashCommand[];
    includeLocal?: boolean;
    localSkills?: readonly SkillEntry[];
  } = {},
): {
  core: AvailableCommand[];
  local: LocalSlashCommand[];
  localSkills: SkillEntry[];
  skills: AvailableCommand[];
  hiddenSkillCount: number;
} {
  const baseLocal =
    options.includeLocal === false ? [] : (options.localCommands ?? LOCAL_SLASH_COMMANDS);
  const query = rawQuery.replace(/\s+/g, " ").trimStart().toLowerCase();
  const typingArgument = query.includes(" ");

  const localPrefix = baseLocal.filter((c) => c.name.toLowerCase().startsWith(query));
  const localParsed =
    options.includeLocal === false
      ? undefined
      : parseLocalSlash(`/${rawQuery}`, baseLocal)?.command;
  const localContains = typingArgument
    ? []
    : baseLocal.filter(
        (c) => !c.name.toLowerCase().startsWith(query) && c.name.toLowerCase().includes(query),
      );
  const localOrdered = [...localPrefix, ...(localParsed ? [localParsed] : []), ...localContains];
  const local = localOrdered.filter((c, i) => localOrdered.indexOf(c) === i);

  // 避免与 SoloLab 内置同名命令重复出现（例如 Agent 也下发了 /new）。
  const localNames = new Set(baseLocal.map((c) => c.name.toLowerCase()));
  const dedupedAgent = agentCommands.filter((c) => !localNames.has(c.name.toLowerCase()));
  const coreAll = dedupedAgent.filter(isCoreAgentCommand);
  const skillsAll = dedupedAgent.filter((c) => !isCoreAgentCommand(c));

  // 已在 .agents/skills/ 扫出的同名 Skill 由 localSkills 统一承载，避免重复出现。
  const localSkillList = [...(options.localSkills ?? [])];
  const localSkillNames = new Set(
    localSkillList.flatMap((s) => [s.name.trim().toLowerCase(), s.dirName.trim().toLowerCase()]),
  );
  const dedupedSkillsAll = skillsAll.filter(
    (c) => !localSkillNames.has(c.name.trim().toLowerCase()),
  );

  if (!query) {
    const visibleLocalSkills = localSkillList.slice(0, 6);
    return {
      core: coreAll,
      local,
      localSkills: visibleLocalSkills,
      skills: [],
      hiddenSkillCount:
        Math.max(0, localSkillList.length - visibleLocalSkills.length) + dedupedSkillsAll.length,
    };
  }

  return {
    core: matchAgentCommands(coreAll, query, typingArgument),
    local,
    localSkills: matchLocalSkills(localSkillList, query, typingArgument),
    skills: matchAgentCommands(dedupedSkillsAll, query, typingArgument),
    hiddenSkillCount: 0,
  };
}

export function filterAgentSlash(
  draft: string,
  agentCommands: AvailableCommand[],
  options: {
    localCommands?: LocalSlashCommand[];
    localSkills?: readonly SkillEntry[];
  } = {},
): {
  core: AvailableCommand[];
  local: LocalSlashCommand[];
  localSkills: SkillEntry[];
  skills: AvailableCommand[];
  hiddenSkillCount: number;
} {
  const text = agentSlashText(draft);
  if (text === undefined) {
    return { core: [], local: [], localSkills: [], skills: [], hiddenSkillCount: 0 };
  }
  return filterAgentSlashQuery(text, agentCommands, options);
}

export function localSlashUnavailable(
  command: LocalSlashCommand,
  state: { running: boolean; hasProject: boolean; hasSession: boolean },
): string | undefined {
  if (command.needsSession && !state.hasSession) return t("coding.slash.unavailable.needsSession");
  if (command.needsProject && !state.hasProject) return t("coding.slash.unavailable.needsProject");
  if (command.idleOnly && state.running) return t("coding.slash.unavailable.idleOnly");
  return undefined;
}
