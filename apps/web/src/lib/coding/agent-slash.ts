import type { AvailableCommand } from "@sololab/desktop/api";

export type LocalSlashCommandId = "new" | "fork" | "diff" | "status" | "model" | "mode" | "init";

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
  { id: "model", name: "model", description: "选择模型和思考强度", idleOnly: true },
  { id: "mode", name: "mode", description: "选择审批与执行模式", idleOnly: true },
  {
    id: "init",
    name: "init",
    description: "生成 AGENTS.md，写下这个项目的约定",
    idleOnly: true,
    needsProject: true,
  },
];

export const AGENT_INIT_PROMPT = `请在当前目录生成一份 AGENTS.md，作为这个项目给 AI 编程助手看的协作说明。
先检查当前目录是否已经有 AGENTS.md；如果有，不要覆盖或修改，直接告诉我。
先看项目结构、构建和测试脚本、代码风格配置、最近的提交，再动笔。
内容简短具体，200 到 400 字左右，用 Markdown 标题分节，可以包括：目录结构、构建 / 测试 / 本地开发命令、代码风格和命名规矩、测试规矩、提交和 PR 规矩。和这个项目无关的节就省掉。`;

/** 输入框开头敲 / 且只有一行时返回 / 后的文本，否则返回 undefined。 */
export function agentSlashText(draft: string): string | undefined {
  if (!draft.startsWith("/") || draft.includes("\n")) return undefined;
  return draft.slice(1);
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

export function filterAgentSlash(
  draft: string,
  agentCommands: AvailableCommand[],
  localCommands: LocalSlashCommand[] = LOCAL_SLASH_COMMANDS,
): { local: LocalSlashCommand[]; agent: AvailableCommand[] } {
  const text = agentSlashText(draft);
  if (text === undefined) return { local: [], agent: [] };
  const query = text.replace(/\s+/g, " ").trimStart().toLowerCase();
  const typingArgument = query.includes(" ");

  const localPrefix = localCommands.filter((c) => c.name.toLowerCase().startsWith(query));
  const localParsed = parseLocalSlash(draft, localCommands)?.command;
  const localContains = typingArgument
    ? []
    : localCommands.filter(
        (c) => !c.name.toLowerCase().startsWith(query) && c.name.toLowerCase().includes(query),
      );
  const localOrdered = [...localPrefix, ...(localParsed ? [localParsed] : []), ...localContains];
  const local = localOrdered.filter((c, i) => localOrdered.indexOf(c) === i);

  // 避免与 SoloLab 内置同名命令重复出现（例如 Agent 也下发了 /new）。
  const localNames = new Set(localCommands.map((c) => c.name.toLowerCase()));
  const dedupedAgent = agentCommands.filter((c) => !localNames.has(c.name.toLowerCase()));
  const token = query.split(" ")[0] ?? "";
  const agentPrefix = dedupedAgent.filter((c) => c.name.toLowerCase().startsWith(token));
  const agentContains = typingArgument
    ? []
    : dedupedAgent.filter(
        (c) =>
          !c.name.toLowerCase().startsWith(token) &&
          (c.name.toLowerCase().includes(token) || c.description.toLowerCase().includes(token)),
      );
  return {
    local,
    agent: typingArgument
      ? dedupedAgent.filter((c) => c.name.toLowerCase() === token)
      : [...agentPrefix, ...agentContains],
  };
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
