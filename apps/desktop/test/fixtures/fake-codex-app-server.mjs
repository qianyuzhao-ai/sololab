#!/usr/bin/env node
/**
 * 测试用假 `codex` CLI：
 * - `--version` 输出模拟版本号；
 * - `app-server --stdio` 模拟官方 Codex App-Server 双向 JSON-RPC 2.0 协议。
 */
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  process.stdout.write("codex-cli 0.174.0-fake\n");
  process.exit(0);
}

if (args[0] !== "app-server") {
  process.stderr.write(`unsupported args: ${args.join(" ")}\n`);
  process.exit(1);
}

const send = (payload) => {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
};

let nextThreadSeq = 1;
let nextTurnSeq = 1;
let nextServerReqId = 1000;
let freeTierOnly = false;

const threads = new Map();
const activeTurns = new Map();
const pendingServerRequests = new Map();

// 预置一条历史会话用于测试 session/list 与 session/load 历史重放。
threads.set("hist-thread-1", {
  id: "hist-thread-1",
  cwd: "/repo/demo",
  name: "历史 Codex 会话",
  preview: "帮我排查登录问题",
  model: "gpt-6.2-sol",
  reasoningEffort: "high",
  approvalPolicy: "on-request",
  sandbox: {
    type: "workspaceWrite",
    writableRoots: [],
    networkAccess: false,
    excludeTmpdirEnvVar: false,
    excludeSlashTmp: false,
  },
  collaborationMode: null,
  config: {},
  developerInstructions: null,
  createdAt: 1733900000,
  updatedAt: 1733900120,
  turns: [
    {
      id: "hist-turn-1",
      status: "completed",
      startedAt: 1733900000,
      completedAt: 1733900010,
      items: [
        {
          type: "userMessage",
          id: "u1",
          clientId: null,
          content: [{ type: "text", text: "帮我排查登录问题", text_elements: [] }],
        },
        {
          type: "reasoning",
          id: "r1",
          summary: ["先查看登录处理函数"],
          content: [],
        },
        {
          type: "commandExecution",
          id: "c1",
          command: "cat src/auth.ts",
          cwd: "/repo/demo",
          status: "completed",
          commandActions: [
            { type: "read", command: "cat src/auth.ts", name: "auth.ts", path: "src/auth.ts" },
          ],
          aggregatedOutput: "export function login() {}",
          exitCode: 0,
          durationMs: 12,
        },
        {
          type: "agentMessage",
          id: "a1",
          text: "已经定位到问题并完成排查。",
          phase: null,
          moderation: null,
          memoryCitation: null,
          delivery: null,
          questions: null,
        },
      ],
    },
  ],
});

function callClient(method, params) {
  const id = nextServerReqId++;
  return new Promise((resolve, reject) => {
    pendingServerRequests.set(String(id), { resolve, reject });
    send({ jsonrpc: "2.0", id, method, params });
  });
}

function handleRequest(id, method, params = {}) {
  switch (method) {
    case "initialize": {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          userAgent: "sololab/0.174.0-fake (Mac OS 27.3.0; arm64)",
          codexHome: "/tmp/fake-codex",
          platformFamily: "unix",
          platformOs: "macos",
        },
      });
      return;
    }

    case "model/list": {
      const data = freeTierOnly
        ? [
            {
              id: "gpt-6-luna",
              model: "gpt-6-luna",
              displayName: "GPT-6-Luna",
              description: "免费套餐主力模型",
              hidden: false,
              isDefault: true,
              defaultReasoningEffort: "medium",
              supportedReasoningEfforts: [
                { reasoningEffort: "low", description: "Low" },
                { reasoningEffort: "medium", description: "Medium" },
                { reasoningEffort: "high", description: "High" },
              ],
            },
          ]
        : [
            {
              id: "gpt-6.2-sol",
              model: "gpt-6.2-sol",
              displayName: "GPT-6.2-Sol",
              description: "默认主力模型",
              hidden: false,
              isDefault: true,
              defaultReasoningEffort: "low",
              supportedReasoningEfforts: [
                { reasoningEffort: "low", description: "Low" },
                { reasoningEffort: "medium", description: "Medium" },
                { reasoningEffort: "high", description: "High" },
                { reasoningEffort: "xhigh", description: "Extra High" },
                { reasoningEffort: "max", description: "Max" },
                { reasoningEffort: "ultra", description: "Ultra" },
              ],
            },
            {
              id: "gpt-5.5",
              model: "gpt-5.5",
              displayName: "GPT-5.5",
              description: "轻量模型",
              hidden: false,
              isDefault: false,
              defaultReasoningEffort: "medium",
              supportedReasoningEfforts: [
                { reasoningEffort: "low", description: "Low" },
                { reasoningEffort: "medium", description: "Medium" },
                { reasoningEffort: "high", description: "High" },
                { reasoningEffort: "xhigh", description: "Extra High" },
              ],
            },
            {
              id: "hidden-internal",
              model: "hidden-internal",
              displayName: "Hidden",
              description: "",
              hidden: true,
              isDefault: false,
              defaultReasoningEffort: "low",
              supportedReasoningEfforts: [],
            },
          ];
      send({
        jsonrpc: "2.0",
        id,
        result: {
          data,
          nextCursor: null,
        },
      });
      return;
    }

    case "config/read": {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          config: {
            model: "gpt-6.2-sol",
            model_reasoning_effort: "medium",
            approval_policy: "on-request",
            sandbox_mode: "workspace-write",
          },
        },
      });
      return;
    }

    case "thread/list": {
      const cwdFilter = typeof params.cwd === "string" ? params.cwd : null;
      const list = [...threads.values()]
        .filter((t) => !cwdFilter || t.cwd === cwdFilter)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((t) => ({
          id: t.id,
          sessionId: t.id,
          cwd: t.cwd,
          name: t.name,
          preview: t.preview,
          model: t.model,
          reasoningEffort: t.reasoningEffort,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
          turns: [],
        }));
      send({
        jsonrpc: "2.0",
        id,
        result: { data: list, nextCursor: null, backwardsCursor: null },
      });
      return;
    }

    case "thread/start": {
      const threadId = `thread-${nextThreadSeq++}`;
      const now = Math.floor(Date.now() / 1000);
      const thread = {
        id: threadId,
        cwd: params.cwd || "/repo/default",
        name: null,
        preview: "",
        model: params.model || "gpt-6.2-sol",
        reasoningEffort: "medium",
        approvalPolicy: params.approvalPolicy || "on-request",
        sandbox:
          params.sandbox === "danger-full-access"
            ? { type: "dangerFullAccess" }
            : params.sandbox === "read-only"
              ? { type: "readOnly", networkAccess: false }
              : {
                  type: "workspaceWrite",
                  writableRoots: [],
                  networkAccess: false,
                  excludeTmpdirEnvVar: false,
                  excludeSlashTmp: false,
                },
        collaborationMode: null,
        config: params.config || {},
        developerInstructions: params.developerInstructions || null,
        createdAt: now,
        updatedAt: now,
        turns: [],
      };
      threads.set(threadId, thread);
      send({
        jsonrpc: "2.0",
        id,
        result: {
          thread: { ...thread, turns: [] },
          model: thread.model,
          modelProvider: "openai",
          cwd: thread.cwd,
          approvalPolicy: thread.approvalPolicy,
          sandbox: thread.sandbox,
          reasoningEffort: thread.reasoningEffort,
        },
      });
      return;
    }

    case "thread/resume": {
      const thread = threads.get(params.threadId);
      if (!thread) {
        send({
          jsonrpc: "2.0",
          id,
          error: { code: -32001, message: `Thread not found: ${params.threadId}` },
        });
        return;
      }
      if (params.config) thread.config = params.config;
      if (params.developerInstructions) thread.developerInstructions = params.developerInstructions;
      send({
        jsonrpc: "2.0",
        id,
        result: {
          thread: {
            ...thread,
            turns: params.excludeTurns ? [] : thread.turns,
          },
          model: thread.model,
          modelProvider: "openai",
          cwd: thread.cwd,
          approvalPolicy: thread.approvalPolicy,
          sandbox: thread.sandbox,
          reasoningEffort: thread.reasoningEffort,
          collaborationMode: thread.collaborationMode,
          turnsBackwardsCursor: null,
          itemsBackwardsCursor: null,
        },
      });
      return;
    }

    case "thread/fork": {
      const source = threads.get(params.threadId);
      if (!source) {
        send({
          jsonrpc: "2.0",
          id,
          error: { code: -32001, message: `Source thread not found: ${params.threadId}` },
        });
        return;
      }
      const forkedId = `thread-fork-${nextThreadSeq++}`;
      const forked = {
        ...source,
        id: forkedId,
        cwd: params.cwd || source.cwd,
        config: params.config || source.config,
        developerInstructions: params.developerInstructions || source.developerInstructions,
        updatedAt: Math.floor(Date.now() / 1000),
      };
      threads.set(forkedId, forked);
      send({
        jsonrpc: "2.0",
        id,
        result: {
          thread: { ...forked, turns: [] },
          model: forked.model,
          modelProvider: "openai",
          cwd: forked.cwd,
          approvalPolicy: forked.approvalPolicy,
          sandbox: forked.sandbox,
          reasoningEffort: forked.reasoningEffort,
        },
      });
      return;
    }

    case "thread/unsubscribe": {
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    case "thread/delete": {
      threads.delete(params.threadId);
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    case "thread/settings/update": {
      const thread = threads.get(params.threadId);
      if (thread) {
        if (params.model) thread.model = params.model;
        if (params.effort !== undefined) thread.reasoningEffort = params.effort;
        if (params.approvalPolicy) thread.approvalPolicy = params.approvalPolicy;
        if (params.sandboxPolicy) thread.sandbox = params.sandboxPolicy;
        if (params.collaborationMode !== undefined) {
          thread.collaborationMode = params.collaborationMode;
        }
      }
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    case "thread/compact/start": {
      const threadId = params.threadId;
      send({ jsonrpc: "2.0", id, result: {} });
      setTimeout(() => {
        send({
          jsonrpc: "2.0",
          method: "thread/compacted",
          params: { threadId, turnId: `compact-${nextTurnSeq++}` },
        });
      }, 15);
      return;
    }

    case "review/start": {
      const threadId = params.threadId;
      const turnId = `turn-${nextTurnSeq++}`;
      const instructions = params.target?.instructions || "uncommitted";
      send({
        jsonrpc: "2.0",
        id,
        result: {
          turn: { id: turnId, items: [], status: "inProgress", error: null },
          reviewThreadId: threadId,
        },
      });
      setTimeout(() => {
        send({
          jsonrpc: "2.0",
          method: "item/agentMessage/delta",
          params: {
            threadId,
            turnId,
            itemId: `rev-${turnId}`,
            delta: `审查完成（${instructions}）`,
          },
        });
        send({
          jsonrpc: "2.0",
          method: "turn/completed",
          params: { threadId, turn: { id: turnId, items: [], status: "completed", error: null } },
        });
      }, 15);
      return;
    }

    case "turn/interrupt": {
      const active = activeTurns.get(params.threadId);
      if (active) {
        activeTurns.delete(params.threadId);
        if (active.timer) clearTimeout(active.timer);
        send({ jsonrpc: "2.0", id, result: {} });
        send({
          jsonrpc: "2.0",
          method: "turn/completed",
          params: {
            threadId: params.threadId,
            turn: { id: active.turnId, items: [], status: "interrupted", error: null },
          },
        });
      } else {
        send({ jsonrpc: "2.0", id, result: {} });
      }
      return;
    }

    case "turn/start": {
      const threadId = params.threadId;
      const thread = threads.get(threadId);
      const turnId = `turn-${nextTurnSeq++}`;
      const text = (params.input || [])
        .filter((i) => i.type === "text")
        .map((i) => i.text)
        .join("\n");

      send({
        jsonrpc: "2.0",
        id,
        result: { turn: { id: turnId, items: [], status: "inProgress", error: null } },
      });

      void runTurnScenario(threadId, thread, turnId, text, params);
      return;
    }

    default: {
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown method: ${method}` },
      });
    }
  }
}

async function runTurnScenario(threadId, thread, turnId, text, params) {
  send({
    jsonrpc: "2.0",
    method: "turn/started",
    params: { threadId, turn: { id: turnId, items: [], status: "inProgress", error: null } },
  });

  if (text.includes("switch-free-plan")) {
    freeTierOnly = true;
    send({
      jsonrpc: "2.0",
      method: "account/updated",
      params: { authMode: "chatgpt", planType: "free" },
    });
    send({
      jsonrpc: "2.0",
      method: "turn/completed",
      params: { threadId, turn: { id: turnId, items: [], status: "completed", error: null } },
    });
    return;
  }

  if (text.includes("auth-error")) {
    send({
      jsonrpc: "2.0",
      method: "turn/completed",
      params: {
        threadId,
        turn: {
          id: turnId,
          items: [],
          status: "failed",
          error: {
            message: "Not logged in",
            codexErrorInfo: "unauthorized",
            additionalDetails: null,
          },
        },
      },
    });
    return;
  }

  if (text.includes("slow-cancel")) {
    const timer = setTimeout(() => {
      activeTurns.delete(threadId);
      send({
        jsonrpc: "2.0",
        method: "turn/completed",
        params: { threadId, turn: { id: turnId, items: [], status: "completed", error: null } },
      });
    }, 10_000);
    activeTurns.set(threadId, { turnId, timer });
    return;
  }

  if (text.includes("ask-cmd-approval")) {
    const res = await callClient("item/commandExecution/requestApproval", {
      kind: "command",
      threadId,
      turnId,
      itemId: `cmd-perm-${turnId}`,
      startedAtMs: Date.now(),
      environmentId: null,
      command: "rm -rf build",
      cwd: thread?.cwd || "/repo/default",
      reason: "清理构建目录",
      proposedExecpolicyAmendment: ["rm", "-rf", "build"],
    });
    send({
      jsonrpc: "2.0",
      method: "item/agentMessage/delta",
      params: {
        threadId,
        turnId,
        itemId: `msg-${turnId}`,
        delta: `CMD_DECISION:${JSON.stringify(res.decision)}`,
      },
    });
    send({
      jsonrpc: "2.0",
      method: "turn/completed",
      params: { threadId, turn: { id: turnId, items: [], status: "completed", error: null } },
    });
    return;
  }

  if (text.includes("ask-file-approval")) {
    const res = await callClient("item/fileChange/requestApproval", {
      threadId,
      turnId,
      itemId: `file-perm-${turnId}`,
      startedAtMs: Date.now(),
      reason: "修改 README.md",
      grantRoot: thread?.cwd || "/repo/default",
    });
    send({
      jsonrpc: "2.0",
      method: "item/agentMessage/delta",
      params: { threadId, turnId, itemId: `msg-${turnId}`, delta: `FILE_DECISION:${res.decision}` },
    });
    send({
      jsonrpc: "2.0",
      method: "turn/completed",
      params: { threadId, turn: { id: turnId, items: [], status: "completed", error: null } },
    });
    return;
  }

  if (text.includes("ask-user-input")) {
    const res = await callClient("item/tool/requestUserInput", {
      threadId,
      turnId,
      itemId: `q-${turnId}`,
      isBlocking: true,
      autoResolutionMs: null,
      questions: [
        {
          id: "q1",
          header: "目标方案",
          question: "选择哪一种存储？",
          isOther: true,
          isSecret: false,
          options: [
            { label: "SQLite", description: "本地轻量数据库" },
            { label: "JSON 文件", description: "简单文件持久化" },
          ],
        },
        {
          id: "q2",
          header: "清理旧数据",
          question: "是否清理旧缓存？",
          isOther: false,
          isSecret: false,
          options: [
            { label: "是", description: "清理" },
            { label: "否", description: "保留" },
          ],
        },
      ],
    });
    send({
      jsonrpc: "2.0",
      method: "item/agentMessage/delta",
      params: {
        threadId,
        turnId,
        itemId: `msg-${turnId}`,
        delta: `USER_ANSWERS:${JSON.stringify(res.answers)}`,
      },
    });
    send({
      jsonrpc: "2.0",
      method: "turn/completed",
      params: { threadId, turn: { id: turnId, items: [], status: "completed", error: null } },
    });
    return;
  }

  // 默认完整流式场景：思考 + 命令 + 文件变更 + MCP + 子代理 + Plan + 正文 + 用量
  send({
    jsonrpc: "2.0",
    method: "item/reasoning/summaryTextDelta",
    params: {
      threadId,
      turnId,
      itemId: `reason-${turnId}`,
      delta: "正在分析任务需求",
      summaryIndex: 0,
    },
  });

  send({
    jsonrpc: "2.0",
    method: "turn/plan/updated",
    params: {
      threadId,
      turnId,
      explanation: "执行步骤",
      plan: [
        { step: "检查文件", status: "completed" },
        { step: "修改实现", status: "inProgress" },
      ],
    },
  });

  send({
    jsonrpc: "2.0",
    method: "item/started",
    params: {
      threadId,
      turnId,
      item: {
        type: "commandExecution",
        id: `cmd-${turnId}`,
        command: "pnpm test",
        cwd: thread?.cwd || "/repo/default",
        status: "inProgress",
        commandActions: [{ type: "unknown", command: "pnpm test" }],
        aggregatedOutput: null,
        exitCode: null,
        durationMs: null,
      },
    },
  });
  send({
    jsonrpc: "2.0",
    method: "item/commandExecution/outputDelta",
    params: { threadId, turnId, itemId: `cmd-${turnId}`, delta: "PASS 10 tests\n" },
  });
  send({
    jsonrpc: "2.0",
    method: "item/completed",
    params: {
      threadId,
      turnId,
      item: {
        type: "commandExecution",
        id: `cmd-${turnId}`,
        command: "pnpm test",
        cwd: thread?.cwd || "/repo/default",
        status: "completed",
        commandActions: [{ type: "unknown", command: "pnpm test" }],
        aggregatedOutput: "PASS 10 tests\n",
        exitCode: 0,
        durationMs: 42,
      },
    },
  });

  send({
    jsonrpc: "2.0",
    method: "item/completed",
    params: {
      threadId,
      turnId,
      item: {
        type: "fileChange",
        id: `fc-${turnId}`,
        status: "completed",
        changes: [
          {
            path: "src/app.ts",
            kind: { type: "update", move_path: null },
            diff: "@@ -1 +1 @@\n-old\n+new\n",
          },
        ],
      },
    },
  });

  send({
    jsonrpc: "2.0",
    method: "item/completed",
    params: {
      threadId,
      turnId,
      item: {
        type: "mcpToolCall",
        id: `mcp-${turnId}`,
        server: "sololab_notes",
        tool: "notes_list",
        status: "completed",
        arguments: {},
        result: {
          content: [{ type: "text", text: "note-1" }],
          structuredContent: null,
          _meta: null,
        },
        error: null,
        durationMs: 8,
      },
    },
  });

  send({
    jsonrpc: "2.0",
    method: "item/completed",
    params: {
      threadId,
      turnId,
      item: {
        type: "collabAgentToolCall",
        id: `sub-${turnId}`,
        tool: "spawnAgent",
        status: "completed",
        senderThreadId: threadId,
        receiverThreadIds: ["child-thread-1"],
        prompt: "调研代码库",
        model: "gpt-5.5",
        reasoningEffort: "low",
        agentsStates: { "child-thread-1": { status: "completed", message: "done" } },
      },
    },
  });

  const replyText = text.includes("inspect-state")
    ? JSON.stringify({
        model: params.model,
        effort: params.effort,
        approvalPolicy: params.approvalPolicy,
        sandboxType: params.sandboxPolicy?.type,
        collabMode: params.collaborationMode?.mode ?? null,
        configKeys: Object.keys(thread?.config || {}).sort(),
        developerInstructions: thread?.developerInstructions || null,
        imageCount: (params.input || []).filter((i) => i.type === "image").length,
      })
    : `Codex 回复：${text}`;

  send({
    jsonrpc: "2.0",
    method: "item/agentMessage/delta",
    params: { threadId, turnId, itemId: `msg-${turnId}`, delta: replyText },
  });

  send({
    jsonrpc: "2.0",
    method: "thread/tokenUsage/updated",
    params: {
      threadId,
      turnId,
      tokenUsage: {
        total: {
          totalTokens: 1500,
          inputTokens: 1000,
          cachedInputTokens: 400,
          cacheWriteInputTokens: 0,
          outputTokens: 500,
          reasoningOutputTokens: 200,
        },
        last: {
          totalTokens: 1500,
          inputTokens: 1000,
          cachedInputTokens: 400,
          cacheWriteInputTokens: 0,
          outputTokens: 500,
          reasoningOutputTokens: 200,
        },
        modelContextWindow: 200000,
      },
    },
  });

  send({
    jsonrpc: "2.0",
    method: "turn/completed",
    params: { threadId, turn: { id: turnId, items: [], status: "completed", error: null } },
  });
}

const rl = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  if (!msg || typeof msg !== "object") return;

  if (msg.id !== undefined && msg.method === undefined) {
    const pending = pendingServerRequests.get(String(msg.id));
    if (!pending) return;
    pendingServerRequests.delete(String(msg.id));
    if (msg.error) {
      pending.reject(new Error(msg.error.message || "client error"));
    } else {
      pending.resolve(msg.result);
    }
    return;
  }

  if (msg.method && msg.id !== undefined) {
    handleRequest(msg.id, msg.method, msg.params || {});
  }
});
