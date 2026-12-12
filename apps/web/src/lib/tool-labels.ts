/**
 * 工具在界面上叫什么、摘要怎么写。纯函数，单独测试。
 * 不认识的工具（以后的远程 MCP）直接显示原名。
 */
import { type MessageKey, t } from "./i18n/index.ts";

const NAME_KEYS: Record<string, MessageKey> = {
  current_time: "coding.tool.name.currentTime",
  list_agents: "coding.tool.name.listAgents",
  remember: "coding.tool.name.remember",
  recall: "coding.tool.name.recall",
  forget: "coding.tool.name.forget",
  load_skill: "coding.tool.name.loadSkill",
  notes_list: "coding.tool.name.notesList",
  notes_search: "coding.tool.name.notesSearch",
  notes_read: "coding.tool.name.notesRead",
  notes_create: "coding.tool.name.notesCreate",
  notes_append: "coding.tool.name.notesAppend",
  notes_replace_block: "coding.tool.name.notesReplaceBlock",
  notes_delete_block: "coding.tool.name.notesDeleteBlock",
  notes_edit_blocks: "coding.tool.name.notesEditBlocks",
  notes_rename: "coding.tool.name.notesRename",
  notes_move: "coding.tool.name.notesMove",
  canvas_list: "coding.tool.name.canvasList",
  canvas_read: "coding.tool.name.canvasRead",
  canvas_create: "coding.tool.name.canvasCreate",
  canvas_set_elements: "coding.tool.name.canvasSetElements",
  canvas_add_elements: "coding.tool.name.canvasAddElements",
  canvas_update_elements: "coding.tool.name.canvasUpdateElements",
  canvas_delete_elements: "coding.tool.name.canvasDeleteElements",
  canvas_rename: "coding.tool.name.canvasRename",
  browser_list_tabs: "coding.tool.name.browserListTabs",
  browser_open: "coding.tool.name.browserOpen",
  browser_select_tab: "coding.tool.name.browserSelectTab",
  browser_close_tab: "coding.tool.name.browserCloseTab",
  browser_navigate: "coding.tool.name.browserNavigate",
  browser_snapshot: "coding.tool.name.browserSnapshot",
  browser_screenshot: "coding.tool.name.browserScreenshot",
  browser_click: "coding.tool.name.browserClick",
  browser_hover: "coding.tool.name.browserHover",
  browser_resize: "coding.tool.name.browserResize",
  browser_type: "coding.tool.name.browserType",
  browser_press_key: "coding.tool.name.browserPressKey",
  browser_scroll: "coding.tool.name.browserScroll",
  browser_wait: "coding.tool.name.browserWait",
  browser_console: "coding.tool.name.browserConsole",
  browser_network: "coding.tool.name.browserNetwork",
  browser_evaluate: "coding.tool.name.browserEvaluate",
  ask_question: "coding.tool.name.askQuestion",
  AskUserQuestion: "coding.tool.name.askQuestion",
  ask_user_question: "coding.tool.name.askQuestion",
  request_user_input: "coding.tool.name.askQuestion",
  request_user_input_async: "coding.tool.name.askQuestion",
  update_steps: "coding.tool.name.updatePlan",
  update_plan: "coding.tool.name.updatePlan",
  TodoWrite: "coding.tool.name.updateTodos",
  todo_write: "coding.tool.name.updateTodos",
  write_todos: "coding.tool.name.updateTodos",
  update_todos: "coding.tool.name.updateTodos",
  invoke_subagent: "coding.tool.name.spawnSubagent",
  define_subagent: "coding.tool.name.defineSubagent",
  manage_subagents: "coding.tool.name.manageSubagents",
  send_message: "coding.tool.name.messageSubagent",
  spawn_agent: "coding.tool.name.spawnSubagent",
  launch_subagent: "coding.tool.name.spawnSubagent",
  create_subagent: "coding.tool.name.spawnSubagent",
  dispatch_agent: "coding.tool.name.spawnSubagent",
  wait_agent: "coding.tool.name.waitSubagent",
  send_input: "coding.tool.name.messageSubagent",
  close_agent: "coding.tool.name.closeSubagent",
  Agent: "coding.tool.name.spawnSubagent",
  Task: "coding.tool.name.spawnSubagent",
};

const MEMORY_MCP_TOOL_RE = /^(?:mcp__?)?sololab_memory(?:__|[_:/.])(remember|recall|forget)$/i;
const NOTES_MCP_TOOL_RE =
  /^(?:mcp__?)?sololab_notes(?:__|[_:/.])(notes_(?:list|search|read|create|append|replace_block|delete_block|edit_blocks|rename|move))$/i;
const CANVAS_MCP_TOOL_RE =
  /^(?:mcp__?)?sololab_canvas(?:__|[_:/.])(canvas_(?:list|read|create|set_elements|add_elements|update_elements|delete_elements|rename))$/i;
const BROWSER_MCP_TOOL_RE =
  /^(?:mcp__?)?sololab_browser(?:__|[_:/.])(browser_(?:list_tabs|open|select_tab|close_tab|navigate|snapshot|screenshot|click|hover|resize|type|press_key|scroll|wait|console|network|evaluate))$/i;

function resolveLabel(name: string, fallback: string): string {
  const key = NAME_KEYS[name];
  return key ? t(key) : fallback;
}

export function toolLabel(toolName: string): string {
  const direct = NAME_KEYS[toolName];
  if (direct) return t(direct);
  const memoryMatch = MEMORY_MCP_TOOL_RE.exec(toolName);
  if (memoryMatch?.[1]) {
    return resolveLabel(memoryMatch[1].toLowerCase(), toolName);
  }
  const notesMatch = NOTES_MCP_TOOL_RE.exec(toolName);
  if (notesMatch?.[1]) {
    return resolveLabel(notesMatch[1].toLowerCase(), toolName);
  }
  const canvasMatch = CANVAS_MCP_TOOL_RE.exec(toolName);
  if (canvasMatch?.[1]) {
    return resolveLabel(canvasMatch[1].toLowerCase(), toolName);
  }
  const browserMatch = BROWSER_MCP_TOOL_RE.exec(toolName);
  if (browserMatch?.[1]) {
    return resolveLabel(browserMatch[1].toLowerCase(), toolName);
  }
  return toolName;
}

/** 摘要：参数里的字符串和数字，用语言分隔符连起来，最多 40 个字。没有就是空。 */
export function toolSummary(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const values = Object.values(input as Record<string, unknown>)
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map(String)
    .filter((v) => v.trim());
  const text = values.join(t("coding.tool.summarySeparator"));
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}

/** 耗时按秒显示，满一分钟后显示分和秒。 */
export function formatDuration(ms: number): string {
  const s = ms / 1000;
  if (s < 0.1) return "<0.1s";
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.min(59, Math.round(s))}s`;
  const seconds = Math.floor(s);
  return t("coding.tool.durationMinSec", {
    minutes: Math.floor(seconds / 60),
    seconds: seconds % 60,
  });
}

/** 参数、结果显示成缩进的 JSON；字符串原样显示。 */
export function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value ?? null, null, 2);
}
