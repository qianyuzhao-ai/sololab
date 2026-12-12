/**
 * SoloLab 本地 MCP 统一注册表。
 *
 * Coding 输入框的 `@` 菜单、已选标签卡片、会话面板「连接器」以及 `/status` 状态弹窗
 * 全部共享这一份列表。后续新增本地 MCP 时，只需往 `LOCAL_MCP_REGISTRY` 追加一项即可。
 */
import type { AgentMcpStatus, AgentPresetId, AgentStatus } from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";

export type LocalMcpIconName = "notes" | "memory" | "canvas" | "browser" | "plug";

export type LocalMcpServerId = string;

export type LocalMcpDescriptor = {
  /** MCP server 名称（与后端 `AgentMcpStatus.name` 一致，如 `sololab_notes`）。 */
  server: LocalMcpServerId;
  /** 界面展示名称（用于 `@标签`、会话面板连接器与状态弹窗）。 */
  label: string;
  /** `@` 菜单里的简短能力说明。 */
  description: string;
  /** `@` 菜单搜索关键词（中文、拼音、英文、server 名等）。 */
  keywords: readonly string[];
  /** 未运行时的提示文案。 */
  unavailableLabel: string;
  /** 注入 `<sololab_mentions>` 时给 ACP Agent 的工具调用说明。 */
  promptInstruction: string;
  /** 图标标识（由 UI 层统一映射为对应图标）。 */
  icon: LocalMcpIconName;
  /** 来源区分：内置 MCP、用户接入的外部 MCP 或已启用 CLI 原生配置的 MCP。 */
  source?: "builtin" | "external" | "cli";
  /** 传输协议类型（外部与 CLI MCP 常用）。 */
  transport?: "http" | "sse" | "stdio";
  /** CLI 原生 MCP 的来源说明（如 `Antigravity · figma`）。 */
  sourceLabel?: string;
  /** CLI 原生 MCP 归属的 ACP Agent 预设列表。 */
  presetIds?: readonly AgentPresetId[];
};

export type ResolvedLocalMcp = LocalMcpDescriptor & {
  /** 运行时状态；undefined 表示尚未提供运行时状态（例如测试或预览默认可用）。 */
  running?: boolean;
  url: string | null;
};

export const LOCAL_MCP_REGISTRY: readonly LocalMcpDescriptor[] = [
  {
    server: "sololab_notes",
    get label() {
      return t("plugins.mcp.builtin.notes.label");
    },
    get description() {
      return t("plugins.mcp.builtin.notes.shortDesc");
    },
    keywords: ["笔记", "biji", "notes", "note", "sololab_notes", "mcp"],
    get unavailableLabel() {
      return t("plugins.mcp.builtin.notes.unavailable");
    },
    promptInstruction:
      "- 本地 MCP「sololab_notes」（SoloLab 笔记）：请主动调用 `sololab_notes` 的工具（`notes_list`、`notes_search`、`notes_read`、`notes_create`、`notes_append`、`notes_replace_block`、`notes_delete_block`、`notes_edit_blocks`、`notes_rename`、`notes_move`）来搜索、读取、新建或按块修改用户的 SoloLab 笔记；修改已有页面时按 `<!-- block:ID -->` 局部修改，不要整页重写；同一页有多处修改时优先用 `notes_edit_blocks` 一次批量提交。",
    icon: "notes",
  },
  {
    server: "sololab_memory",
    get label() {
      return t("plugins.mcp.builtin.memory.label");
    },
    get description() {
      return t("plugins.mcp.builtin.memory.shortDesc");
    },
    keywords: ["个人记忆", "记忆", "jiyi", "memory", "memories", "sololab_memory", "mcp"],
    get unavailableLabel() {
      return t("plugins.mcp.builtin.memory.unavailable");
    },
    promptInstruction:
      "- 本地 MCP「sololab_memory」（SoloLab 个人记忆）：请主动调用 `sololab_memory` 的工具（`recall`、`remember`、`forget`）来检索、记录或删除跨项目共享的个人习惯与偏好。",
    icon: "memory",
  },
  {
    server: "sololab_canvas",
    get label() {
      return t("plugins.mcp.builtin.canvas.label");
    },
    get description() {
      return t("plugins.mcp.builtin.canvas.shortDesc");
    },
    keywords: ["画布", "huabu", "canvas", "excalidraw", "白板", "流程图", "sololab_canvas", "mcp"],
    get unavailableLabel() {
      return t("plugins.mcp.builtin.canvas.unavailable");
    },
    promptInstruction:
      "- 本地 MCP「sololab_canvas」（SoloLab 画布 / Excalidraw）：请主动调用 `sololab_canvas` 的工具（`canvas_list`、`canvas_read`、`canvas_create`、`canvas_set_elements`、`canvas_add_elements`、`canvas_update_elements`、`canvas_delete_elements`、`canvas_rename`）来查看、新建或编辑用户的 Excalidraw 画布。",
    icon: "canvas",
  },
  {
    server: "sololab_browser",
    get label() {
      return t("plugins.mcp.builtin.browser.label");
    },
    get description() {
      return t("plugins.mcp.builtin.browser.shortDesc");
    },
    keywords: [
      "浏览器",
      "liulanqi",
      "browser",
      "网页",
      "页面",
      "预览",
      "截图",
      "sololab_browser",
      "mcp",
    ],
    get unavailableLabel() {
      return t("plugins.mcp.builtin.browser.unavailable");
    },
    promptInstruction:
      "- 本地 MCP「sololab_browser」（SoloLab 内置浏览器）：请主动调用 `sololab_browser` 的工具（`browser_list_tabs`、`browser_open`、`browser_select_tab`、`browser_close_tab`、`browser_navigate`、`browser_snapshot`、`browser_screenshot`、`browser_click`、`browser_hover`、`browser_resize`、`browser_type`、`browser_press_key`、`browser_scroll`、`browser_wait`、`browser_console`、`browser_network`、`browser_evaluate`）查看或操作用户右侧栏里的内置浏览器（保留当前登录态）；查看页面内容优先用 `browser_snapshot`，确认视觉效果用 `browser_screenshot`，多端断点或深浅色验收用 `browser_resize`，排查接口报错用 `browser_network` 与 `browser_console`。",
    icon: "browser",
  },
];

const BY_SERVER = new Map<string, LocalMcpDescriptor>(
  LOCAL_MCP_REGISTRY.map((item) => [item.server, item]),
);

export function findLocalMcp(server: string): LocalMcpDescriptor | undefined {
  return BY_SERVER.get(server);
}

/** 从 `AgentStatus` 提取统一的本地 MCP 运行时状态列表。 */
export function extractLocalMcpStatuses(
  status?: Pick<
    AgentStatus,
    "localMcps" | "notesMcp" | "memoryMcp" | "canvasMcp" | "browserMcp"
  > | null,
): AgentMcpStatus[] {
  if (!status) return [];
  if (status.localMcps?.length) return [...status.localMcps];
  return [status.notesMcp, status.memoryMcp, status.canvasMcp, status.browserMcp].filter(
    (item): item is AgentMcpStatus => Boolean(item),
  );
}

function fallbackDescriptor(status: AgentMcpStatus): LocalMcpDescriptor {
  const isCli = status.source === "cli";
  const isExternal = status.source === "external";
  const transportKeywords = status.transport ? [status.transport] : [];
  return {
    server: status.name,
    label: status.name,
    description:
      status.description?.trim() ||
      (isCli && status.sourceLabel
        ? status.sourceLabel
        : isExternal || isCli
          ? t("plugins.mcp.fallback.externalDesc")
          : t("plugins.mcp.fallback.localDesc", { name: status.name })),
    keywords: [
      status.name,
      "mcp",
      ...transportKeywords,
      ...(status.sourceLabel ? [status.sourceLabel] : []),
      ...(isCli ? ["cli"] : []),
      ...(isExternal ? ["external", "外部"] : []),
    ],
    unavailableLabel:
      isExternal || isCli
        ? t("plugins.mcp.fallback.externalUnavailable", { name: status.name })
        : t("plugins.mcp.fallback.localUnavailable", { name: status.name }),
    promptInstruction:
      isExternal || isCli
        ? `- MCP「${status.name}」：请主动调用 \`${status.name}\` 提供的工具完成用户的请求。`
        : `- 本地 MCP「${status.name}」：请主动调用 \`${status.name}\` 提供的工具完成用户的请求。`,
    icon: "plug",
    source: status.source,
    transport: status.transport,
    ...(status.sourceLabel ? { sourceLabel: status.sourceLabel } : {}),
    ...(status.presetIds ? { presetIds: [...status.presetIds] } : {}),
  };
}

/**
 * 将注册表与后端运行时状态合并：
 * - 始终按 `LOCAL_MCP_REGISTRY` 的顺序返回已注册的本地 MCP；
 * - 若后端额外上报了尚未登记在注册表中的本地或外部 MCP，也自动追加到末尾，不漏展示。
 */
export function resolveLocalMcps(statuses?: readonly AgentMcpStatus[]): ResolvedLocalMcp[] {
  const statusByName = new Map<string, AgentMcpStatus>(
    (statuses ?? []).map((item) => [item.name, item]),
  );
  const resolved: ResolvedLocalMcp[] = LOCAL_MCP_REGISTRY.map((descriptor) => {
    const runtime = statusByName.get(descriptor.server);
    statusByName.delete(descriptor.server);
    return {
      ...descriptor,
      source: runtime?.source ?? "builtin",
      transport: runtime?.transport ?? "http",
      running: runtime?.running,
      url: runtime?.url ?? null,
    };
  });
  for (const extra of statusByName.values()) {
    resolved.push({
      ...fallbackDescriptor(extra),
      running: extra.running,
      url: extra.url,
    });
  }
  return resolved;
}

export function buildLocalMcpInstruction(server: string, label: string): string {
  const descriptor = findLocalMcp(server);
  if (descriptor) return descriptor.promptInstruction;
  return `- 本地 MCP「${server}」（${label}）：请主动调用 \`${server}\` 提供的工具完成用户的请求。`;
}
