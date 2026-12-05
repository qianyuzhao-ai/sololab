/**
 * 生成并维护 SoloLab 内建的 Pi 扩展脚本（纯 JS，零外部依赖）。
 *
 * 为什么用扩展而不是改用户的 ~/.pi/agent 配置：
 * 1. 通过环境变量把每次会话动态传入的 SoloLab 内置 MCP、外部 MCP 挂载到当前会话，不污染用户全局 mcp.json；
 * 2. 在 tool_call 钩子中实现 default / accept-edits / auto / plan 四档权限控制与逐次审批弹窗；
 * 3. 通过 before_agent_start 把 SoloLab 常驻记忆与附带目录上下文追加入系统提示词。
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const EXTENSION_FILENAME = "sololab-pi-bridge.js";

/** 内建扩展源码：写盘为纯 ESM JS，避免托管安装版 Pi 的 jiti 路径解析差异。 */
export const PI_BRIDGE_EXTENSION_SOURCE = `const READ_ONLY_TOOLS = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "tool_search",
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
  "update_steps",
  "ask_question",
]);

const VALID_MODES = new Set(["default", "accept-edits", "auto", "plan"]);

function parseMcpEntries(raw) {
  if (!raw || typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function (pi) {
  let currentMode = VALID_MODES.has(process.env.SOLOLAB_PI_MODE || "")
    ? process.env.SOLOLAB_PI_MODE
    : "default";
  const alwaysAllowedTools = new Set();
  const alwaysRejectedTools = new Set();

  for (const entry of parseMcpEntries(process.env.SOLOLAB_PI_MCP_SERVERS)) {
    if (!entry || typeof entry.name !== "string" || !entry.config || typeof entry.config !== "object") {
      continue;
    }
    try {
      pi.registerMcpServer(entry.name, entry.config);
    } catch {
      // 单条 MCP 注册失败（例如同名冲突或校验失败）不阻断整个会话启动。
    }
  }

  pi.on("before_agent_start", async (event) => {
    const extra = (process.env.SOLOLAB_PI_APPEND_SYSTEM_PROMPT || "").trim();
    if (!extra) return;
    const base = typeof event.systemPrompt === "string" ? event.systemPrompt : "";
    if (base.includes(extra)) return;
    return {
      systemPrompt: base ? base + "\\n\\n" + extra : extra,
    };
  });

  pi.registerCommand("sololab-mode", {
    description: "Internal SoloLab permission mode sync",
    handler: async (args) => {
      const next = String(args || "").trim().toLowerCase();
      if (VALID_MODES.has(next)) {
        currentMode = next;
      }
    },
  });

  if (typeof pi.registerTool === "function") {
    pi.registerTool({
      name: "update_steps",
      label: "Update Steps",
      description:
        "Show the user a live checklist of the steps you are carrying out. Always send the full ordered list when starting a multi-step task and update statuses as you move on.",
      promptSnippet: "Show and update a live checklist of ordered task steps in the UI",
      promptGuidelines: [
        "Use update_steps when carrying out a multi-step task (3+ steps) to show live progress in SoloLab; always send the full ordered list and update statuses as you progress.",
      ],
      parameters: {
        type: "object",
        properties: {
          explanation: { type: "string" },
          steps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                status: {
                  type: "string",
                  enum: ["pending", "in_progress", "done", "skipped", "failed"],
                },
              },
              required: ["title", "status"],
            },
          },
        },
        required: ["steps"],
      },
      async execute(_toolCallId, params) {
        const steps = Array.isArray(params?.steps) ? params.steps : [];
        return {
          content: [{ type: "text", text: "Updated checklist (" + steps.length + " steps)." }],
          details: { steps },
        };
      },
    });

    pi.registerTool({
      name: "ask_question",
      label: "Ask Question",
      description:
        "Ask the user one or more multiple-choice questions to clarify requirements. After calling this tool, stop your turn immediately without extra text so the user can respond.",
      promptSnippet: "Ask the user one or more structured multiple-choice questions via an interactive card",
      promptGuidelines: [
        "Use ask_question to clarify ambiguous requirements with multiple-choice options. Immediately after calling ask_question, stop your turn with NO additional text output so the interactive questionnaire card stays active for the user.",
      ],
      parameters: {
        type: "object",
        properties: {
          questions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                header: { type: "string" },
                question: { type: "string" },
                is_multi_select: { type: "boolean" },
                options: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      label: { type: "string" },
                      description: { type: "string" },
                      recommended: { type: "boolean" },
                    },
                    required: ["label"],
                  },
                },
              },
              required: ["question", "options"],
            },
          },
        },
        required: ["questions"],
      },
      async execute(_toolCallId, params) {
        const questions = Array.isArray(params?.questions) ? params.questions : [];
        return {
          content: [
            {
              type: "text",
              text: "Questions have been presented to the user in SoloLab. End your turn immediately with NO extra text so the user can submit their answers in the next message.",
            },
          ],
          details: { questions },
        };
      },
    });
  }

  pi.on("tool_call", async (event, ctx) => {
    const toolName = String(event.toolName || "");
    if (READ_ONLY_TOOLS.has(toolName)) return;
    if (/^mcp__sololab_memory__/i.test(toolName)) return;
    if (currentMode === "auto") return;

    if (currentMode === "plan") {
      return {
        block: true,
        reason: "当前处于 Plan 只读规划模式，禁止修改文件或执行命令。请先输出方案或让用户切换模式。",
      };
    }

    if (currentMode === "accept-edits" && (toolName === "edit" || toolName === "write")) {
      return;
    }

    const approvalKey = toolName;
    if (alwaysAllowedTools.has(approvalKey)) return;
    if (alwaysRejectedTools.has(approvalKey)) {
      return { block: true, reason: "用户已设置始终拒绝此操作" };
    }

    if (!ctx || !ctx.hasUI) {
      return { block: true, reason: "当前非交互环境，已拦截需要确认的操作" };
    }

    const payload = JSON.stringify({
      toolCallId: event.toolCallId,
      toolName,
      input: event.input,
    });

    let decision;
    try {
      decision = await ctx.ui.select("__SOLOLAB_PERMISSION__:" + payload, [
        "allow_once",
        "allow_always",
        "reject_once",
        "reject_always",
      ]);
    } catch {
      return { block: true, reason: "权限确认已取消" };
    }

    if (decision === "allow_once") return;
    if (decision === "allow_always") {
      alwaysAllowedTools.add(approvalKey);
      return;
    }
    if (decision === "reject_always") {
      alwaysRejectedTools.add(approvalKey);
      return { block: true, reason: "用户已设置始终拒绝此操作" };
    }
    return { block: true, reason: "用户拒绝了本次工具调用" };
  });
}
`;

/** 确保内建扩展脚本已原子落盘，并返回绝对路径。 */
export async function ensurePiBridgeExtension(
  dir = join(tmpdir(), "sololab-pi-bridge"),
): Promise<string> {
  const filePath = join(dir, EXTENSION_FILENAME);
  try {
    const existing = await readFile(filePath, "utf8");
    if (existing === PI_BRIDGE_EXTENSION_SOURCE) {
      return filePath;
    }
  } catch {
    // 尚未创建或读取失败，继续写入。
  }

  await mkdir(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tempPath, PI_BRIDGE_EXTENSION_SOURCE, "utf8");
  await rename(tempPath, filePath);
  return filePath;
}
