#!/usr/bin/env node
/**
 * 假的 `pi --mode rpc` 子进程夹具，专供 PiAcpBridge 与 AgentCenter 集成测试。
 *
 * 严格使用 `\n` 拆行，与真实 Pi CLI 一致（防止字符串中 `\u2028`/`\u2029` 被 split）。
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";

const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  process.stdout.write("1.8.0\n");
  process.exit(0);
}

function getArgValue(flag) {
  const idx = argv.indexOf(flag);
  return idx >= 0 && idx + 1 < argv.length ? argv[idx + 1] : undefined;
}

const sessionFlagFile = getArgValue("--session");
const forkFlagFile = getArgValue("--fork");

const MODELS = [
  {
    provider: "deepseek",
    id: "deepseek-flash",
    name: "DeepSeek Flash",
    reasoning: true,
    contextWindow: 128000,
    thinkingLevelMap: { off: "off", high: "high", max: "max" },
  },
  {
    provider: "anthropic",
    id: "claude-opus-4-5",
    name: "Claude Opus 4.5",
    reasoning: false,
    contextWindow: 200000,
  },
];

let currentModel = MODELS[0];
let currentThinking = "high";
let currentMode = process.env.SOLOLAB_PI_MODE || "default";
let cumulativeCost = 0;
let contextTokens = 1200;
const sessionName = "Fake Pi 会话";
let sessionId = "pi-sess-new-1";
let sessionFile = sessionFlagFile || "/tmp/fake-pi-sessions/pi-sess-new-1.jsonl";
let preloadedEntries;
let preloadedLeafId = null;

function loadJsonlSession(filePath) {
  const raw = readFileSync(filePath, "utf8");
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const header = lines.length > 0 ? JSON.parse(lines[0]) : {};
  const entries = [];
  let leafId = null;
  for (let i = 1; i < lines.length; i += 1) {
    const entry = JSON.parse(lines[i]);
    if (entry && typeof entry.id === "string") {
      leafId = entry.id;
    }
    entries.push(entry);
  }
  return {
    id: typeof header.id === "string" ? header.id : "pi-loaded",
    entries,
    leafId,
  };
}

if (sessionFlagFile) {
  try {
    const loaded = loadJsonlSession(sessionFlagFile);
    sessionId = loaded.id;
    sessionFile = sessionFlagFile;
    preloadedEntries = loaded.entries;
    preloadedLeafId = loaded.leafId;
  } catch {
    sessionId = "pi-sess-reopened";
  }
} else if (forkFlagFile) {
  try {
    const loaded = loadJsonlSession(forkFlagFile);
    sessionId = `${loaded.id}-fork`;
    sessionFile = `${forkFlagFile}.fork.jsonl`;
    preloadedEntries = loaded.entries;
    preloadedLeafId = loaded.leafId;
  } catch {
    sessionId = "pi-sess-forked";
  }
}

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function respond(id, command, success, dataOrError) {
  if (success) {
    send({ type: "response", id, command, success: true, data: dataOrError ?? {} });
  } else {
    send({
      type: "response",
      id,
      command,
      success: false,
      error: typeof dataOrError === "string" ? dataOrError : "RPC 命令失败",
    });
  }
}

const pendingUiResponses = new Map();
let activeAbortResolve = null;

function askExtensionSelect(uiId, title, options) {
  return new Promise((resolve) => {
    pendingUiResponses.set(uiId, resolve);
    send({
      type: "extension_ui_request",
      id: uiId,
      method: "select",
      title,
      options,
    });
  });
}

function availableLevelsForCurrentModel() {
  if (currentModel.reasoning === false) return ["off"];
  return ["off", "high", "max"];
}

async function runFakeTurn(message, images) {
  if (message.includes("__auth_error__")) {
    send({ type: "message_start", message: { role: "assistant" } });
    send({
      type: "message_end",
      message: {
        role: "assistant",
        stopReason: "error",
        errorMessage: "No API key found for provider deepseek",
        provider: currentModel.provider,
        model: currentModel.id,
      },
    });
    send({ type: "agent_settled", aborted: false });
    return;
  }

  if (message.includes("__slow__")) {
    send({ type: "message_start", message: { role: "assistant" } });
    send({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "正在等待..." },
    });
    const aborted = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        activeAbortResolve = null;
        resolve(false);
      }, 2000);
      activeAbortResolve = () => {
        clearTimeout(timer);
        activeAbortResolve = null;
        resolve(true);
      };
    });
    send({
      type: "message_end",
      message: {
        role: "assistant",
        stopReason: aborted ? "aborted" : "stop",
        provider: currentModel.provider,
        model: currentModel.id,
      },
    });
    send({ type: "agent_settled", aborted });
    return;
  }

  send({ type: "message_start", message: { role: "assistant" } });

  if (message.includes("__perm__")) {
    const uiResp = await askExtensionSelect(
      "ui-perm-1",
      `__SOLOLAB_PERMISSION__:${JSON.stringify({
        toolCallId: "tc-perm-1",
        toolName: "bash",
        input: { command: "echo dangerous" },
      })}`,
      ["allow_once", "allow_always", "reject_once", "reject_always"],
    );
    const value = typeof uiResp?.value === "string" ? uiResp.value : "";
    if (value === "allow_once" || value === "allow_always") {
      send({
        type: "tool_execution_start",
        toolCallId: "tc-perm-1",
        toolName: "bash",
        args: { command: "echo dangerous" },
      });
      send({
        type: "tool_execution_end",
        toolCallId: "tc-perm-1",
        toolName: "bash",
        isError: false,
        result: { content: [{ type: "text", text: "perm-ok" }] },
      });
      send({
        type: "message_update",
        assistantMessageEvent: { type: "text_delta", delta: `已批准:${value}` },
      });
    } else {
      send({
        type: "message_update",
        assistantMessageEvent: {
          type: "text_delta",
          delta: `已拦截:${uiResp?.cancelled ? "cancelled" : value || "rejected"}`,
        },
      });
    }
    send({
      type: "message_end",
      message: {
        role: "assistant",
        stopReason: "stop",
        provider: currentModel.provider,
        model: currentModel.id,
      },
    });
    send({ type: "agent_settled", aborted: false });
    return;
  }

  if (message.includes("__debug_env__")) {
    const info = {
      argv,
      mode: currentMode,
      envMode: process.env.SOLOLAB_PI_MODE,
      mcpServers: JSON.parse(process.env.SOLOLAB_PI_MCP_SERVERS || "[]"),
      appendSystemPrompt: process.env.SOLOLAB_PI_APPEND_SYSTEM_PROMPT || "",
      imagesCount: Array.isArray(images) ? images.length : 0,
    };
    send({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: `DEBUG:${JSON.stringify(info)}` },
    });
    send({
      type: "message_end",
      message: {
        role: "assistant",
        stopReason: "stop",
        provider: currentModel.provider,
        model: currentModel.id,
      },
    });
    send({ type: "agent_settled", aborted: false });
    return;
  }

  send({
    type: "message_update",
    assistantMessageEvent: { type: "thinking_delta", delta: "先分析问题\u2028再给出方案" },
  });

  if (message.includes("__edit__")) {
    send({
      type: "tool_execution_start",
      toolCallId: "tc-edit-1",
      toolName: "edit",
      args: { path: "src/app.ts", edits: [{ oldText: "oldVal", newText: "newVal" }] },
    });
    send({
      type: "tool_execution_update",
      toolCallId: "tc-edit-1",
      toolName: "edit",
      args: { path: "src/app.ts" },
      partialResult: { content: [{ type: "text", text: "applying..." }] },
    });
    send({
      type: "tool_execution_end",
      toolCallId: "tc-edit-1",
      toolName: "edit",
      isError: false,
      result: {
        content: [{ type: "text", text: "Updated src/app.ts" }],
        details: { diff: "@@ -1 +1 @@\n-oldVal\n+newVal", firstChangedLine: 3 },
      },
    });
  }

  const replyText = message.includes("__unicode_sep__")
    ? "第一段\u2028第二段\u2029第三段"
    : `收到:${message}`;
  send({
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", delta: replyText },
  });

  cumulativeCost += 0.0042;
  contextTokens = 2150;
  send({
    type: "message_end",
    message: {
      role: "assistant",
      stopReason: "stop",
      provider: currentModel.provider,
      model: currentModel.id,
      usage: {
        input: 1000,
        output: 250,
        cacheRead: 400,
        cacheWrite: 50,
        reasoning: 100,
        totalTokens: 1700,
        cost: { total: 0.0042 },
      },
    },
  });
  send({ type: "agent_settled", aborted: false });
}

const decoder = new StringDecoder("utf8");
let buffer = "";

function handleLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  const cmd = JSON.parse(trimmed);

  if (cmd.type === "extension_ui_response") {
    const resolver = pendingUiResponses.get(cmd.id);
    if (resolver) {
      pendingUiResponses.delete(cmd.id);
      resolver(cmd);
    }
    return;
  }

  const id = cmd.id;
  switch (cmd.type) {
    case "get_state": {
      respond(id, "get_state", true, {
        sessionId,
        sessionFile,
        sessionName,
        model: currentModel,
        thinkingLevel: currentThinking,
      });
      return;
    }
    case "get_available_models": {
      respond(id, "get_available_models", true, { models: MODELS });
      return;
    }
    case "get_available_thinking_levels": {
      respond(id, "get_available_thinking_levels", true, {
        levels: availableLevelsForCurrentModel(),
      });
      return;
    }
    case "get_commands": {
      respond(id, "get_commands", true, {
        commands: [
          { name: "sololab-mode", description: "Internal", source: "extension" },
          {
            name: "gsap-core",
            description: "Global skill",
            source: "skill",
            sourceInfo: { scope: "user", baseDir: join(homedir(), ".agents") },
          },
          { name: "review", description: "代码审查", source: "extension" },
        ],
      });
      return;
    }
    case "set_model": {
      const found = MODELS.find(
        (m) => m.id === cmd.modelId && (!cmd.provider || m.provider === cmd.provider),
      );
      if (!found) {
        respond(id, "set_model", false, `未知模型: ${cmd.modelId}`);
        return;
      }
      currentModel = found;
      if (currentModel.reasoning === false) {
        currentThinking = "off";
      }
      respond(id, "set_model", true, { model: currentModel });
      return;
    }
    case "set_thinking_level": {
      const allowed = availableLevelsForCurrentModel();
      if (!allowed.includes(cmd.level)) {
        respond(id, "set_thinking_level", false, `不支持思考等级: ${cmd.level}`);
        return;
      }
      currentThinking = cmd.level;
      respond(id, "set_thinking_level", true, { level: currentThinking });
      return;
    }
    case "get_entries": {
      respond(id, "get_entries", true, {
        entries: preloadedEntries ?? [],
        leafId: preloadedLeafId,
      });
      return;
    }
    case "get_session_stats": {
      respond(id, "get_session_stats", true, {
        cost: cumulativeCost,
        contextUsage: {
          tokens: contextTokens,
          contextWindow: currentModel.contextWindow,
        },
      });
      return;
    }
    case "compact": {
      contextTokens = 512;
      respond(id, "compact", true, { summary: cmd.customInstructions || "ok" });
      return;
    }
    case "clear_queue": {
      respond(id, "clear_queue", true, {});
      return;
    }
    case "abort": {
      if (activeAbortResolve) activeAbortResolve();
      respond(id, "abort", true, {});
      return;
    }
    case "prompt": {
      const msg = typeof cmd.message === "string" ? cmd.message : "";
      if (msg.startsWith("/sololab-mode ")) {
        currentMode = msg.slice("/sololab-mode ".length).trim();
        respond(id, "prompt", true, { disposition: "handled" });
        return;
      }
      respond(id, "prompt", true, { disposition: "started" });
      setTimeout(() => {
        void runFakeTurn(msg, cmd.images);
      }, 5);
      return;
    }
    default: {
      respond(id, cmd.type, false, `不支持的命令: ${cmd.type}`);
    }
  }
}

process.stdin.on("data", (chunk) => {
  buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);
  let idx = buffer.indexOf("\n");
  while (idx !== -1) {
    let line = buffer.slice(0, idx);
    if (line.endsWith("\r")) line = line.slice(0, -1);
    buffer = buffer.slice(idx + 1);
    handleLine(line);
    idx = buffer.indexOf("\n");
  }
});

process.stdin.on("end", () => {
  const rest = buffer + decoder.end();
  if (rest.trim()) handleLine(rest);
  process.exit(0);
});
