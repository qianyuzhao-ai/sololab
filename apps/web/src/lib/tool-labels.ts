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
};

export function toolLabel(toolName: string): string {
  return NAMES[toolName] ?? toolName;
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
