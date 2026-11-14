import type { v2 } from "@sololab/codex-protocol";

/**
 * Coding 输入框的 / 命令（2026-11-08 定）。
 * 输入框开头敲 /，上方弹出命令面板：上面是命令，下面是 Codex 看得到的 Skill。
 * 命令名可以带空格（比如 "review branch"），解析时按最长的命令名匹配，后面剩下的是参数。
 */
export type SlashCommandId =
  | "review"
  | "review-branch"
  | "review-commit"
  | "compact"
  | "new"
  | "fork"
  | "rename"
  | "archive"
  | "goal"
  | "diff"
  | "usage"
  | "usage-reset"
  | "status"
  | "model"
  | "permissions"
  | "mcp"
  | "init";

export type SlashCommand = {
  id: SlashCommandId;
  /** 敲在 / 后面的名字。 */
  name: string;
  description: string;
  /** 需要参数时，面板上显示的写法。 */
  argument?: { placeholder: string; required: boolean };
  /** 模型回复中不能用（会打断或跟这一轮冲突）。 */
  idleOnly?: boolean;
  /** 要有项目目录才有意义。 */
  needsProject?: boolean;
  /** 要有会话才能用。新聊天发出第一条消息前还没有会话。 */
  needsThread?: boolean;
};

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: "review",
    name: "review",
    description: "审查未提交的改动",
    idleOnly: true,
    needsProject: true,
    needsThread: true,
  },
  {
    id: "review-branch",
    name: "review branch",
    description: "跟某个分支比，审查改动",
    argument: { placeholder: "分支名", required: true },
    idleOnly: true,
    needsProject: true,
    needsThread: true,
  },
  {
    id: "review-commit",
    name: "review commit",
    description: "审查某个 commit",
    argument: { placeholder: "commit", required: true },
    idleOnly: true,
    needsProject: true,
    needsThread: true,
  },
  {
    id: "compact",
    name: "compact",
    description: "把对话压缩成摘要，腾出上下文",
    idleOnly: true,
    needsThread: true,
  },
  { id: "new", name: "new", description: "在当前项目开一个新会话" },
  {
    id: "fork",
    name: "fork",
    description: "从当前会话分叉出一个新会话",
    idleOnly: true,
    needsThread: true,
  },
  {
    id: "rename",
    name: "rename",
    description: "给会话改名",
    argument: { placeholder: "新名字", required: true },
    needsThread: true,
  },
  {
    id: "archive",
    name: "archive",
    description: "归档当前会话",
    idleOnly: true,
    needsThread: true,
  },
  {
    id: "goal",
    name: "goal",
    description: "设定长任务的目标；不带内容是查看，clear 是清除",
    argument: { placeholder: "目标", required: false },
    needsThread: true,
  },
  { id: "diff", name: "diff", description: "查看工作区改动", needsProject: true },
  { id: "usage", name: "usage", description: "查看订阅额度" },
  { id: "usage-reset", name: "usage reset", description: "用掉一次额度重置" },
  { id: "status", name: "status", description: "查看当前会话的设置和用量" },
  { id: "model", name: "model", description: "选择模型、思考强度和速度", idleOnly: true },
  { id: "permissions", name: "permissions", description: "选择审批模式", idleOnly: true },
  { id: "mcp", name: "mcp", description: "查看 Codex 接着的 MCP 服务" },
  {
    id: "init",
    name: "init",
    description: "生成 AGENTS.md，写下这个项目的约定",
    idleOnly: true,
    needsProject: true,
  },
];

/** /init 发给 Codex 的话。 */
export const INIT_PROMPT = `请在当前目录生成一份 AGENTS.md，作为这个项目给 AI 编程助手看的协作说明。
先检查当前目录是否已经有 AGENTS.md；如果有，不要覆盖或修改，直接告诉我。
先看项目结构、构建和测试脚本、代码风格配置、最近的提交，再动笔。
内容简短具体，200 到 400 字左右，用 Markdown 标题分节，可以包括：目录结构、构建 / 测试 / 本地开发命令、代码风格和命名规矩、测试规矩、提交和 PR 规矩。和这个项目无关的节就省掉。`;

/**
 * 输入框里的内容是不是在敲命令：以 / 开头、只有一行。返回 / 后面的部分，不是就返回 undefined。
 */
export function slashText(draft: string): string | undefined {
  if (!draft.startsWith("/") || draft.includes("\n")) return undefined;
  return draft.slice(1);
}

/** 按最长的命令名匹配，比如 "review branch main" 匹配到 review-branch，参数是 main。 */
export function parseSlash(
  draft: string,
  commands: SlashCommand[] = SLASH_COMMANDS,
): { command: SlashCommand; argument: string } | undefined {
  const text = slashText(draft);
  if (text === undefined) return undefined;
  const normalized = text.replace(/\s+/g, " ").trimStart();
  let best: SlashCommand | undefined;
  for (const command of commands) {
    const matches = normalized === command.name || normalized.startsWith(`${command.name} `);
    if (matches && (!best || command.name.length > best.name.length)) best = command;
  }
  if (!best) return undefined;
  return { command: best, argument: normalized.slice(best.name.length).trim() };
}

/**
 * 面板上列哪些项。按 / 后面的字过滤：
 * - 命令名以它开头的排前面（"/review " 会列出 review branch、review commit）；
 * - 已经敲完一个命令名、后面在写参数时，这个命令排在开头匹配的后面（"/rename foo" 只列 rename）；
 * - 还没敲空格时，名字里包含它的命令排最后，Skill 按名字包含过滤。
 */
export function filterSlash(
  draft: string,
  skills: v2.SkillMetadata[],
  commands: SlashCommand[] = SLASH_COMMANDS,
): { commands: SlashCommand[]; skills: v2.SkillMetadata[] } {
  const text = slashText(draft);
  if (text === undefined) return { commands: [], skills: [] };
  const query = text.replace(/\s+/g, " ").trimStart().toLowerCase();
  const typingArgument = query.includes(" ");
  const prefix = commands.filter((c) => c.name.startsWith(query));
  const parsed = parseSlash(draft, commands)?.command;
  const contains = typingArgument
    ? []
    : commands.filter((c) => !c.name.startsWith(query) && c.name.includes(query));
  const ordered = [...prefix, ...(parsed ? [parsed] : []), ...contains];
  const enabledSkills = skills.filter((skill) => skill.enabled);
  return {
    commands: ordered.filter((c, i) => ordered.indexOf(c) === i),
    skills: typingArgument
      ? []
      : query
        ? enabledSkills.filter((skill) => skill.name.toLowerCase().includes(query))
        : enabledSkills,
  };
}

/** 命令现在能不能用；不能用时给一句原因，面板上灰掉并显示。 */
export function slashUnavailable(
  command: SlashCommand,
  state: { running: boolean; hasProject: boolean; hasThread: boolean },
): string | undefined {
  if (command.needsThread && !state.hasThread) return "发出第一条消息后可用";
  if (command.needsProject && !state.hasProject) return "需要先选项目";
  if (command.idleOnly && state.running) return "回复结束后可用";
  return undefined;
}
