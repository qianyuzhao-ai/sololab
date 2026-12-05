import type { AvailableCommand, SkillEntry } from "@sololab/desktop/api";

export type LocalSlashCommandId = "new" | "fork" | "diff" | "status" | "init";

export type LocalSlashCommand = {
  id: LocalSlashCommandId;
  name: string;
  description: string;
  argument?: { placeholder: string; required: boolean };
  idleOnly?: boolean;
  needsProject?: boolean;
  needsSession?: boolean;
  needsFork?: boolean;
};

export const LOCAL_SLASH_COMMANDS: LocalSlashCommand[] = [
  { id: "new", name: "new", description: "在当前项目开一个新会话" },
  {
    id: "fork",
    name: "fork",
    description: "从当前会话分叉出一个新会话",
    idleOnly: true,
    needsSession: true,
    needsFork: true,
  },
  { id: "diff", name: "diff", description: "查看工作区改动", needsProject: true },
  { id: "status", name: "status", description: "查看当前会话的设置和用量" },
  {
    id: "init",
    name: "init",
    description: "生成 AGENTS.md，写下这个项目的约定",
    idleOnly: true,
    needsProject: true,
  },
];

const AGENT_COMMAND_NOTES: Record<string, string> = {
  swarm: "启动蜂群多 Agent 并行协作",
  plan: "先分析制定计划，再动手修改",
  goal: "持续推进直到目标彻底完成",
  compact: "压缩对话历史，释放上下文空间",
  teamwork: "多 Agent 团队协作推进大型任务",
  boost: "深度思考、多视角规划与严格验证",
  browser: "调用浏览器 Agent 执行网页任务",
  "grill-me": "通过交互式提问对齐设计方案",
  learn: "沉淀对话中的规则或可复用技能",
  schedule: "设置定时循环或延时执行任务",
  "deep-research": "并行调研并输出带引用的研究报告",
  workflow: "启动或管理已保存的工作流",
  context: "查看当前上下文窗口与会话统计",
  "session-info": "查看当前会话详情与用量",
  "always-approve": "开关自动批准全部工具执行",
};

const CORE_AGENT_COMMANDS = new Set(Object.keys(AGENT_COMMAND_NOTES));

export const AGENT_INIT_PROMPT = `请在当前目录生成一份 AGENTS.md，作为这个项目给 AI 编程助手看的协作说明。
先检查当前目录是否已经有 AGENTS.md；如果有，不要覆盖或修改，直接告诉我。
先看项目结构、构建和测试脚本、代码风格配置、最近的提交，再动笔。
内容简短具体，200 到 400 字左右，用 Markdown 标题分节，可以包括：目录结构、构建 / 测试 / 本地开发命令、代码风格和命名规矩、测试规矩、提交和 PR 规矩。和这个项目无关的节就省掉。`;

/** 判断一条 ACP 下发命令是否属于高频核心命令（其余归为 Skills）。 */
export function isCoreAgentCommand(command: AvailableCommand): boolean {
  return CORE_AGENT_COMMANDS.has(command.name.toLowerCase()) || Boolean(command.input?.hint);
}

/** 核心命令优先展示简短中文一行注释，Skill 保留原有描述。 */
export function formatAgentCommandDescription(command: AvailableCommand): string {
  return AGENT_COMMAND_NOTES[command.name.toLowerCase()] ?? command.description;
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
    canFork?: boolean;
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
    options.includeLocal === false
      ? []
      : (options.localCommands ?? LOCAL_SLASH_COMMANDS).filter(
          (c) => !(c.needsFork && options.canFork === false),
        );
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
    canFork?: boolean;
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
  state: { running: boolean; hasProject: boolean; hasSession: boolean; canFork: boolean },
): string | undefined {
  if (command.needsFork && !state.canFork) return "当前 Agent 不支持分叉";
  if (command.needsSession && !state.hasSession) return "发出第一条消息后可用";
  if (command.needsProject && !state.hasProject) return "需要先选项目";
  if (command.idleOnly && state.running) return "回复结束后可用";
  return undefined;
}
