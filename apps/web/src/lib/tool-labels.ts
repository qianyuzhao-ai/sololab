/**
 * 工具在界面上叫什么、摘要怎么写。纯函数，单独测试。
 * 不认识的工具（以后的远程 MCP）直接显示原名。
 */

const NAMES: Record<string, string> = {
  current_time: "查时间",
  list_agents: "查看工作 agent",
  remember: "保存记忆",
  recall: "查找记忆",
  forget: "删除记忆",
  load_skill: "加载 Skill",
  notes_list: "列出笔记",
  notes_search: "搜索笔记",
  notes_read: "读取笔记",
  notes_create: "新建笔记",
  notes_append: "追加笔记内容",
  notes_replace_block: "修改笔记块",
  notes_delete_block: "删除笔记块",
  notes_edit_blocks: "批量修改笔记",
  notes_rename: "重命名笔记",
  notes_move: "移动笔记",
  ask_question: "向你提问",
  AskUserQuestion: "向你提问",
  ask_user_question: "向你提问",
  request_user_input: "向你提问",
  request_user_input_async: "向你提问",
  update_steps: "更新执行计划",
  update_plan: "更新执行计划",
  TodoWrite: "更新任务清单",
  todo_write: "更新任务清单",
  write_todos: "更新任务清单",
  update_todos: "更新任务清单",
};

const MEMORY_MCP_TOOL_RE = /^(?:mcp__?)?sololab_memory(?:__|[_:/.])(remember|recall|forget)$/i;
const NOTES_MCP_TOOL_RE =
  /^(?:mcp__?)?sololab_notes(?:__|[_:/.])(notes_(?:list|search|read|create|append|replace_block|delete_block|edit_blocks|rename|move))$/i;

export function toolLabel(toolName: string): string {
  const direct = NAMES[toolName];
  if (direct) return direct;
  const memoryMatch = MEMORY_MCP_TOOL_RE.exec(toolName);
  if (memoryMatch?.[1]) {
    return NAMES[memoryMatch[1].toLowerCase()] ?? toolName;
  }
  const notesMatch = NOTES_MCP_TOOL_RE.exec(toolName);
  if (notesMatch?.[1]) {
    return NAMES[notesMatch[1].toLowerCase()] ?? toolName;
  }
  return toolName;
}

/** 摘要：参数里的字符串和数字，用「、」连起来，最多 40 个字。没有就是空。 */
export function toolSummary(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const values = Object.values(input as Record<string, unknown>)
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map(String)
    .filter((v) => v.trim());
  const text = values.join("、");
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}

/** 耗时按秒显示，满一分钟后显示分和秒。 */
export function formatDuration(ms: number): string {
  const s = ms / 1000;
  if (s < 0.1) return "<0.1s";
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.min(59, Math.round(s))}s`;
  const seconds = Math.floor(s);
  return `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
}

/** 参数、结果显示成缩进的 JSON；字符串原样显示。 */
export function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value ?? null, null, 2);
}
