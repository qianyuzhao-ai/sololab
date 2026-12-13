/**
 * 假的 ACP stdio 服务，给 AgentCenter 单元测试用。
 * 支持标准 JSON-RPC 2.0 NDJSON 协议和所有 Block 1 涉及的 ACP 方法。
 */
import { createInterface } from "node:readline";

let nextSession = 1;
let nextPerm = 1;
const sessions = new Map();
const pendingPermResolvers = new Map();
const activePrompts = new Map();

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function reply(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function replyError(id, code, message, data) {
  send({ jsonrpc: "2.0", id, error: { code, message, ...(data !== undefined ? { data } : {}) } });
}

function notify(method, params) {
  send({ jsonrpc: "2.0", method, params });
}

createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY }).on(
  "line",
  (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);

    // 客户端对服务端请求的回复（例如 session/request_permission）
    if (!msg.method && msg.id !== undefined) {
      const resolver = pendingPermResolvers.get(msg.id);
      if (resolver) {
        pendingPermResolvers.delete(msg.id);
        resolver(msg);
      }
      return;
    }

    const { id, method, params = {} } = msg;

    switch (method) {
      case "initialize": {
        if (process.env.FAKE_ACP_FAIL_INIT === "1") {
          replyError(id, -32603, "模拟握手失败");
          return;
        }
        if (
          process.env.FAKE_ACP_REJECT_SUBAGENT_CAP === "1" &&
          params?.clientCapabilities?.subagents !== undefined
        ) {
          replyError(id, -32602, "Unknown client capability: subagents");
          return;
        }
        reply(id, {
          protocolVersion: 1,
          agentInfo: { name: "Fake ACP Server", version: "1.0.0" },
          agentCapabilities: {
            loadSession: true,
            promptCapabilities: { image: true, audio: false, embeddedContext: true },
            sessionCapabilities: {
              list: {},
              fork: {},
              close: {},
              ...(process.env.FAKE_ACP_SUPPORT_DELETE === "1" ? { delete: {} } : {}),
            },
          },
          authMethods: [{ id: "oauth-personal", name: "Google OAuth", description: "个人登录" }],
          _meta: {
            noProxy: process.env.NO_PROXY ?? "",
            clientCapabilities: params?.clientCapabilities ?? {},
          },
        });
        return;
      }

      case "session/new": {
        if (params.cwd === "/auth-required") {
          replyError(id, -32000, "请先执行 agy acp --login 登录", { method: "oauth-personal" });
          return;
        }
        const sessionId = `s${nextSession++}`;
        const record = {
          sessionId,
          cwd: params.cwd,
          title: `会话 ${sessionId}`,
          updatedAt: new Date().toISOString(),
          mcpServers: params.mcpServers ?? [],
          history: [],
          mode: "default",
          model: "gemini-4-neon",
        };
        sessions.set(sessionId, record);
        reply(id, {
          sessionId,
          configOptions: [
            {
              type: "select",
              id: "model",
              name: "Model",
              category: "model",
              currentValue: record.model,
              options: [
                { value: "gemini-4-neon", name: "Gemini 4 Neon" },
                { value: "claude-sonnet-5.5", name: "Claude Sonnet 5.5" },
              ],
            },
          ],
          modes: {
            currentModeId: record.mode,
            availableModes: [
              { id: "default", name: "Default" },
              { id: "auto", name: "Auto" },
              { id: "plan", name: "Plan" },
            ],
          },
          _meta: {
            mcpServers: record.mcpServers,
            antigravity: { tier: { name: "Google AI Ultra", id: "g1-ultra-lite-tier" } },
          },
        });
        return;
      }

      case "session/list": {
        const list = [...sessions.values()]
          .filter((item) => !params.cwd || item.cwd === params.cwd)
          .map(({ sessionId, cwd, title, updatedAt }) => ({ sessionId, cwd, title, updatedAt }));
        reply(id, { sessions: list });
        return;
      }

      case "session/load": {
        const record = sessions.get(params.sessionId);
        if (!record) {
          replyError(id, -32002, "Session not found", { sessionId: params.sessionId });
          return;
        }
        for (const update of record.history) {
          notify("session/update", { sessionId: params.sessionId, update });
        }
        reply(id, {
          configOptions: [
            {
              type: "select",
              id: "model",
              name: "Model",
              category: "model",
              currentValue: record.model,
              options: [{ value: record.model, name: record.model }],
            },
          ],
          modes: {
            currentModeId: record.mode,
            availableModes: [
              { id: "default", name: "Default" },
              { id: "auto", name: "Auto" },
              { id: "plan", name: "Plan" },
            ],
          },
          _meta: { mcpServers: params.mcpServers ?? [] },
        });
        return;
      }

      case "session/fork": {
        const source = sessions.get(params.sessionId);
        if (!source) {
          replyError(id, -32002, "Session not found", { sessionId: params.sessionId });
          return;
        }
        const sessionId = `s${nextSession++}`;
        sessions.set(sessionId, {
          ...source,
          sessionId,
          cwd: params.cwd,
          history: [...source.history],
        });
        reply(id, { sessionId });
        return;
      }

      case "session/close": {
        sessions.delete(params.sessionId);
        reply(id, {});
        return;
      }

      case "session/delete": {
        sessions.delete(params.sessionId);
        reply(id, {});
        return;
      }

      case "session/set_config_option": {
        const record = sessions.get(params.sessionId);
        if (params.configId === "mode" && typeof params.value === "string") {
          if (record) record.mode = params.value;
          reply(id, {
            configOptions: [
              {
                type: "select",
                id: "mode",
                name: "模式",
                category: "mode",
                currentValue: params.value,
                options: [
                  { value: "default", name: "Default" },
                  { value: "auto", name: "Auto" },
                  { value: "plan", name: "Plan" },
                ],
              },
            ],
          });
          return;
        }
        if (record && params.configId === "model" && typeof params.value === "string") {
          record.model = params.value;
        }
        reply(id, {
          configOptions: [
            {
              type: "select",
              id: params.configId,
              name: "Model",
              category: "model",
              currentValue: String(params.value),
              options: [{ value: String(params.value), name: String(params.value) }],
            },
          ],
        });
        return;
      }

      case "session/set_mode": {
        const record = sessions.get(params.sessionId);
        if (record) record.mode = params.modeId;
        reply(id, {});
        return;
      }

      case "session/prompt": {
        const blocks = Array.isArray(params.prompt) ? params.prompt : [];
        const firstText = blocks.find((b) => b.type === "text")?.text ?? "";
        const record = sessions.get(params.sessionId);

        if (firstText === "__crash__") {
          process.exit(1);
        }

        if (firstText === "__auth__") {
          replyError(id, -32000, "认证已过期");
          return;
        }

        if (
          firstText === "__approve__" ||
          firstText === "__approve_memory__" ||
          firstText === "__approve_notes__" ||
          firstText === "__approve_subagent_notes__" ||
          firstText === "__approve_external_mcp__" ||
          firstText === "__approve_lazy_mcp__" ||
          firstText === "__approve_cmd_with_mcp_title__"
        ) {
          const permRpcId = `srv-perm-${nextPerm++}`;
          const targetSessionId =
            firstText === "__approve_subagent_notes__"
              ? `${params.sessionId}-child`
              : params.sessionId;
          if (firstText === "__approve_subagent_notes__") {
            notify("session/update", {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "subagent_update",
                sessionId: targetSessionId,
                title: "Notes Worker",
                state: { state: "running" },
              },
            });
          }
          const finish = (permMsg) => {
            activePrompts.delete(params.sessionId);
            const outcome = permMsg?.result?.outcome;
            notify("session/update", {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "agent_message_chunk",
                content: {
                  type: "text",
                  text: `approval:${outcome?.outcome}:${outcome?.optionId ?? ""}`,
                },
              },
            });
            reply(id, { stopReason: "end_turn" });
          };
          pendingPermResolvers.set(permRpcId, finish);
          activePrompts.set(params.sessionId, () => {
            pendingPermResolvers.delete(permRpcId);
            notify("$/cancel_request", { requestId: permRpcId });
            reply(id, { stopReason: "cancelled" });
          });
          if (firstText === "__approve_lazy_mcp__") {
            notify("session/update", {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "tool_call",
                toolCallId: `tc-${permRpcId}`,
                name: "call_mcp_tool",
                title: "调用外部工具",
                kind: "other",
                rawInput: { ServerName: "stitch", ToolName: "list_projects" },
              },
            });
          }
          const toolCallByTrigger = {
            __approve__: {
              toolCallId: `tc-${permRpcId}`,
              title: "执行测试命令",
              kind: "execute",
              rawInput: { command: "pnpm test" },
            },
            __approve_memory__: {
              toolCallId: `tc-${permRpcId}`,
              name: "mcp_sololab_memory_remember",
              title: "mcp_sololab_memory_remember",
              kind: "other",
              rawInput: { content: "喜欢深色模式" },
            },
            __approve_notes__: {
              toolCallId: `tc-${permRpcId}`,
              name: "mcp_sololab_notes_notes_create",
              title: "mcp_sololab_notes_notes_create",
              kind: "other",
              rawInput: { title: "测试笔记" },
            },
            __approve_subagent_notes__: {
              toolCallId: `tc-${permRpcId}`,
              name: "mcp_sololab_notes_notes_create",
              title: "mcp_sololab_notes_notes_create",
              kind: "other",
              rawInput: { title: "子智能体测试笔记" },
            },
            __approve_external_mcp__: {
              toolCallId: `tc-${permRpcId}`,
              name: "mcp__github__create_issue",
              title: "mcp__github__create_issue",
              kind: "other",
              rawInput: { title: "Bug" },
            },
            __approve_lazy_mcp__: {
              toolCallId: `tc-${permRpcId}`,
              title: "调用外部工具",
              kind: "other",
            },
            __approve_cmd_with_mcp_title__: {
              toolCallId: `tc-${permRpcId}`,
              name: "run_command",
              title: "echo mcp_sololab_notes_notes_read",
              kind: "execute",
              rawInput: { command: "echo mcp_sololab_notes_notes_read" },
            },
          };
          const options =
            firstText === "__approve_notes__" ||
            firstText === "__approve_subagent_notes__" ||
            firstText === "__approve_external_mcp__" ||
            firstText === "__approve_lazy_mcp__"
              ? [
                  { optionId: "allow_once", name: "允许一次", kind: "allow_once" },
                  { optionId: "allow_always", name: "始终允许", kind: "allow_always" },
                  { optionId: "reject_once", name: "拒绝", kind: "reject_once" },
                ]
              : [
                  { optionId: "allow_once", name: "允许一次", kind: "allow_once" },
                  { optionId: "reject_once", name: "拒绝", kind: "reject_once" },
                ];
          send({
            jsonrpc: "2.0",
            id: permRpcId,
            method: "session/request_permission",
            params: {
              sessionId: targetSessionId,
              toolCall: toolCallByTrigger[firstText],
              options,
            },
          });
          return;
        }

        if (firstText === "__hang__") {
          activePrompts.set(params.sessionId, () => {
            reply(id, { stopReason: "cancelled" });
          });
          return;
        }

        const imageBlock = blocks.find((b) => b.type === "image");
        const replyText = imageBlock
          ? `echo:${firstText}|image:${imageBlock.mimeType}:${imageBlock.data.length}`
          : `echo:${firstText}`;

        const userUpdate = {
          sessionUpdate: "user_message_chunk",
          content: { type: "text", text: firstText },
        };
        const agentUpdate = {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: replyText },
        };
        if (record) record.history.push(userUpdate, agentUpdate);

        notify("session/update", { sessionId: params.sessionId, update: agentUpdate });
        reply(id, { stopReason: "end_turn", _meta: { promptBlocks: blocks } });
        return;
      }

      case "session/cancel": {
        const cancel = activePrompts.get(params.sessionId);
        if (cancel) {
          activePrompts.delete(params.sessionId);
          cancel();
        }
        return;
      }

      default: {
        if (id !== undefined) replyError(id, -32601, `Method not found: ${method}`);
      }
    }
  },
);
