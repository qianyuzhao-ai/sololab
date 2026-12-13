import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  AcpClient,
  type AgentEvent,
  isAuthRequiredError,
  type SessionNotification,
} from "@sololab/agent-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { AgentCenter } from "../src/main/agent-center.ts";
import { AgentConfigStore } from "../src/main/agent-config.ts";
import { clonePiModes, PiAcpBridge } from "../src/main/pi-acp-bridge.ts";
import { ensurePiBridgeExtension } from "../src/main/pi-bridge-extension.ts";
import {
  findPiSessionFile,
  listPiSessions,
  replayPiSessionEntries,
} from "../src/main/pi-sessions.ts";
import { ThreadOrigins } from "../src/main/thread-origins.ts";
import { UsageStore } from "../src/main/usage-store.ts";
import { UsageTracker } from "../src/main/usage-tracker.ts";

const fakePiRpc = join(import.meta.dirname, "fixtures", "fake-pi-rpc.mjs");

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

function writeJsonl(filePath: string, rows: unknown[]): void {
  mkdirSync(join(filePath, ".."), { recursive: true });
  writeFileSync(filePath, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");
}

function createPiClient(options: {
  sessionsDir: string;
  extensionDir: string;
  onPermission?: Parameters<AcpClient["onPermissionRequest"]>[0];
}) {
  const notifications: SessionNotification[] = [];
  const messageListeners = new Set<(line: string) => void>();
  const closeListeners = new Set<(reason: string) => void>();

  const bridge = new PiAcpBridge({
    sessionsDir: options.sessionsDir,
    extensionDir: options.extensionDir,
    onMessage: (line) => {
      for (const listener of messageListeners) listener(line);
    },
    onClose: (reason) => {
      for (const listener of closeListeners) listener(reason);
    },
  });

  const client = AcpClient.fromLineTransport({
    send: async (line) => bridge.send(line),
    onMessage: (listener) => {
      messageListeners.add(listener);
      return () => {
        messageListeners.delete(listener);
      };
    },
    onClose: (listener) => {
      closeListeners.add(listener);
      return () => {
        closeListeners.delete(listener);
      };
    },
    close: () => {
      void bridge.stop("client closed");
    },
  });

  client.onSessionUpdate((n) => notifications.push(n));
  if (options.onPermission) {
    client.onPermissionRequest(options.onPermission);
  }

  cleanups.push(async () => {
    await bridge.shutdown();
    client.close();
  });

  return { bridge, client, notifications };
}

describe("pi-sessions", () => {
  it("扫描并按 cwd 与更新时间列出原生 Pi 会话，优先使用 session_info 标题", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-pi-sess-list-"));
    const repoAFile = join(dir, "--repo-a--", "2026-12-05_sess-a.jsonl");
    const repoBFile = join(dir, "--repo-b--", "2026-12-05_sess-b.jsonl");
    const brokenFile = join(dir, "--broken--", "broken.jsonl");

    writeJsonl(repoAFile, [
      {
        type: "session",
        version: 3,
        id: "sess-a",
        timestamp: "2026-12-05T08:00:00.000Z",
        cwd: "/repo/a/",
      },
      {
        type: "message",
        id: "m1",
        parentId: null,
        timestamp: "2026-12-05T08:01:00.000Z",
        message: {
          role: "user",
          content: "<sololab_memory>\n记忆内容\n</sololab_memory>\n请帮我检查 bug",
        },
      },
      {
        type: "session_info",
        id: "si1",
        parentId: "m1",
        timestamp: "2026-12-05T09:00:00.000Z",
        name: "自定义标题 A",
      },
    ]);

    writeJsonl(repoBFile, [
      {
        type: "session",
        version: 3,
        id: "sess-b",
        timestamp: "2026-12-05T10:00:00.000Z",
        cwd: "/repo/b",
      },
      {
        type: "message",
        id: "m2",
        parentId: null,
        timestamp: "2026-12-05T10:05:00.000Z",
        message: {
          role: "user",
          content: [
            { type: "text", text: "<sololab_skills>技能</sololab_skills>\n\n第二条会话主题" },
          ],
        },
      },
    ]);

    mkdirSync(join(brokenFile, ".."), { recursive: true });
    writeFileSync(brokenFile, "{bad json\n", "utf8");

    const all = await listPiSessions({ sessionsDir: dir });
    expect(all.map((s) => s.sessionId)).toEqual(["sess-b", "sess-a"]);
    expect(all[0]?.title).toBe("第二条会话主题");
    expect(all[1]?.title).toBe("自定义标题 A");

    const onlyA = await listPiSessions({ sessionsDir: dir, cwd: "/repo/a" });
    expect(onlyA).toHaveLength(1);
    expect(onlyA[0]?.sessionId).toBe("sess-a");

    const found = await findPiSessionFile("sess-a", dir);
    expect(found?.sessionFile).toBe(repoAFile);
  });

  it("按 leafId 还原活跃树形分支、diff、compaction 与 bashExecution", () => {
    const entries = [
      {
        type: "message",
        id: "u1",
        parentId: null,
        timestamp: "2026-12-05T08:00:00.000Z",
        message: { role: "user", content: "修改文件", timestamp: 1000 },
      },
      {
        type: "message",
        id: "dead-branch",
        parentId: "u1",
        timestamp: "2026-12-05T08:00:10.000Z",
        message: { role: "user", content: "废弃分支消息", timestamp: 1500 },
      },
      {
        type: "message",
        id: "a1",
        parentId: "u1",
        timestamp: "2026-12-05T08:01:00.000Z",
        message: {
          role: "assistant",
          timestamp: 2000,
          durationMs: 350,
          content: [
            { type: "thinking", thinking: "思考步骤" },
            {
              type: "toolCall",
              id: "tc1",
              name: "edit",
              arguments: { path: "src/index.ts", edits: [{ oldText: "a", newText: "b" }] },
            },
            { type: "text", text: "搞定" },
          ],
        },
      },
      {
        type: "message",
        id: "tr1",
        parentId: "a1",
        timestamp: "2026-12-05T08:01:05.000Z",
        message: {
          role: "toolResult",
          toolCallId: "tc1",
          toolName: "edit",
          isError: false,
          content: [{ type: "text", text: "ok" }],
          details: { firstChangedLine: 7, diff: "@@" },
        },
      },
      {
        type: "compaction",
        id: "cmp1",
        parentId: "tr1",
        timestamp: "2026-12-05T08:02:00.000Z",
      },
      {
        type: "message",
        id: "bash1",
        parentId: "cmp1",
        timestamp: "2026-12-05T08:03:00.000Z",
        message: {
          role: "bashExecution",
          command: "pnpm test",
          output: "all passed",
          exitCode: 0,
        },
      },
    ];

    const replayed = replayPiSessionEntries(entries, "bash1", "/workspace");
    const serialized = JSON.stringify(replayed);
    expect(serialized).not.toContain("废弃分支消息");

    expect(replayed[0]).toMatchObject({
      update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: "修改文件" } },
      meta: { timestamp: 1000 },
    });
    expect(replayed[1]).toMatchObject({
      update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "思考步骤" } },
      meta: { startedAt: 2000, completedAt: 2350 },
    });
    expect(replayed[2]?.update).toMatchObject({
      sessionUpdate: "tool_call",
      toolCallId: "tc1",
      kind: "edit",
      title: "编辑 index.ts",
    });
    expect(replayed[4]?.update).toMatchObject({
      sessionUpdate: "tool_call_update",
      toolCallId: "tc1",
      status: "completed",
      locations: [{ path: "/workspace/src/index.ts", line: 7 }],
      content: [{ type: "diff", path: "/workspace/src/index.ts", oldText: "a", newText: "b" }],
    });
    expect(replayed[5]?.update).toEqual({
      sessionUpdate: "compaction_update",
      compactionId: "cmp1",
      status: "completed",
    });
    expect(replayed[6]?.update).toMatchObject({
      sessionUpdate: "tool_call",
      toolCallId: "bash-bash1",
      name: "bash",
    });
    expect(replayed[7]?.update).toMatchObject({
      sessionUpdate: "tool_call_update",
      toolCallId: "bash-bash1",
      status: "completed",
    });
  });
});

describe("pi-bridge-extension", () => {
  it("幂等写盘纯 ESM JS 并可成功注册 MCP、权限门禁与模式切换指令", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-pi-ext-"));
    const first = await ensurePiBridgeExtension(dir);
    const second = await ensurePiBridgeExtension(dir);
    expect(first).toBe(second);
    const content = readFileSync(first, "utf8");
    expect(content).toContain("sololab-mode");

    const mod = (await import(pathToFileURL(first).href)) as {
      default: (pi: unknown) => void;
    };
    const handlers = new Map<string, (event: unknown, ctx?: unknown) => Promise<unknown>>();
    const commands = new Map<string, (args?: string) => Promise<void>>();
    const registeredMcps: Array<{ name: string; config: unknown }> = [];
    const registeredTools = new Map<
      string,
      {
        name: string;
        execute: (id: string, params: unknown) => Promise<unknown>;
      }
    >();

    const prevMcp = process.env.SOLOLAB_PI_MCP_SERVERS;
    const prevMode = process.env.SOLOLAB_PI_MODE;
    const prevPrompt = process.env.SOLOLAB_PI_APPEND_SYSTEM_PROMPT;
    process.env.SOLOLAB_PI_MCP_SERVERS = JSON.stringify([
      { name: "sololab_notes", config: { url: "http://127.0.0.1:47821/mcp", exposure: "direct" } },
    ]);
    process.env.SOLOLAB_PI_MODE = "default";
    process.env.SOLOLAB_PI_APPEND_SYSTEM_PROMPT = "常驻记忆段落";

    try {
      mod.default({
        registerMcpServer: (name: string, config: unknown) => registeredMcps.push({ name, config }),
        on: (event: string, fn: (e: unknown, c?: unknown) => Promise<unknown>) =>
          handlers.set(event, fn),
        registerCommand: (name: string, spec: { handler: (args?: string) => Promise<void> }) =>
          commands.set(name, spec.handler),
        registerTool: (def: {
          name: string;
          execute: (id: string, params: unknown) => Promise<unknown>;
        }) => registeredTools.set(def.name, def),
      });

      expect(registeredMcps).toEqual([
        {
          name: "sololab_notes",
          config: { url: "http://127.0.0.1:47821/mcp", exposure: "direct" },
        },
      ]);

      expect(registeredTools.has("update_steps")).toBe(true);
      expect(registeredTools.has("ask_question")).toBe(true);

      const updateStepsRes = await registeredTools
        .get("update_steps")
        ?.execute("tc-steps", { steps: [{ title: "第一步", status: "in_progress" }] });
      expect(updateStepsRes).toMatchObject({
        details: { steps: [{ title: "第一步", status: "in_progress" }] },
      });

      const askQuestionRes = await registeredTools.get("ask_question")?.execute("tc-q", {
        questions: [{ question: "选哪个", options: [{ label: "A" }] }],
      });
      expect(askQuestionRes).toMatchObject({
        details: { questions: [{ question: "选哪个", options: [{ label: "A" }] }] },
      });

      const beforeStart = handlers.get("before_agent_start");
      expect(await beforeStart?.({ systemPrompt: "基础提示" })).toEqual({
        systemPrompt: "基础提示\n\n常驻记忆段落",
      });

      const toolCall = handlers.get("tool_call");
      // 只读工具、记忆 MCP 及交互 UI 工具默认放行
      expect(await toolCall?.({ toolName: "read" }, { hasUI: false })).toBeUndefined();
      expect(await toolCall?.({ toolName: "update_steps" }, { hasUI: false })).toBeUndefined();
      expect(await toolCall?.({ toolName: "ask_question" }, { hasUI: false })).toBeUndefined();
      expect(
        await toolCall?.({ toolName: "mcp__sololab_memory__remember" }, { hasUI: false }),
      ).toBeUndefined();

      // 切换为 plan 拦截写入，但仍放行 update_steps 与 ask_question
      await commands.get("sololab-mode")?.("plan");
      const blockedPlan = (await toolCall?.({ toolName: "edit" }, { hasUI: true })) as {
        block?: boolean;
      };
      expect(blockedPlan?.block).toBe(true);
      expect(await toolCall?.({ toolName: "update_steps" }, { hasUI: true })).toBeUndefined();
      expect(await toolCall?.({ toolName: "ask_question" }, { hasUI: true })).toBeUndefined();

      // 切换为 accept-edits 自动放行 edit 但仍确认 bash
      await commands.get("sololab-mode")?.("accept-edits");
      expect(await toolCall?.({ toolName: "edit" }, { hasUI: true })).toBeUndefined();

      let selectedTitle = "";
      const allowBash = await toolCall?.(
        { toolCallId: "tc1", toolName: "bash", input: { command: "ls" } },
        {
          hasUI: true,
          ui: {
            select: async (title: string) => {
              selectedTitle = title;
              return "allow_always";
            },
          },
        },
      );
      expect(allowBash).toBeUndefined();
      expect(selectedTitle.startsWith("__SOLOLAB_PERMISSION__:")).toBe(true);
      // allow_always 后不再弹 ui.select
      expect(await toolCall?.({ toolName: "bash" }, { hasUI: false })).toBeUndefined();
    } finally {
      if (prevMcp === undefined) delete process.env.SOLOLAB_PI_MCP_SERVERS;
      else process.env.SOLOLAB_PI_MCP_SERVERS = prevMcp;
      if (prevMode === undefined) delete process.env.SOLOLAB_PI_MODE;
      else process.env.SOLOLAB_PI_MODE = prevMode;
      if (prevPrompt === undefined) delete process.env.SOLOLAB_PI_APPEND_SYSTEM_PROMPT;
      else process.env.SOLOLAB_PI_APPEND_SYSTEM_PROMPT = prevPrompt;
    }
  });
});

describe("PiAcpBridge", () => {
  it("支持 initialize 探测、MCP/系统提示注入、流式输出、U+2028/U+2029、diff 与用量统计", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-pi-bridge-"));
    const sessionsDir = join(dir, "sessions");
    const extensionDir = join(dir, "ext");
    const { bridge, client, notifications } = createPiClient({ sessionsDir, extensionDir });

    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakePiRpc],
      env: process.env,
    }));

    const initRes = await client.initialize({
      protocolVersion: 1,
      clientInfo: { name: "sololab-test", title: "SoloLab", version: "1.0.0" },
    });
    expect(initRes.agentInfo).toEqual({
      name: "pi",
      title: "Pi Coding Agent",
      version: "1.8.0",
    });
    expect(initRes.agentCapabilities?.sessionCapabilities?.systemPrompt).toEqual({});
    const meta = initRes._meta as {
      modelState?: {
        currentModelId?: string;
        availableModels?: Array<{ modelId: string; _meta?: Record<string, unknown> }>;
      };
      availableCommands?: Array<{ name: string }>;
    };
    expect(meta.modelState?.currentModelId).toBe("deepseek/deepseek-flash");
    expect(meta.modelState?.availableModels?.[0]?._meta?.reasoningEffortId).toBe("thought_level");
    const cmdNames = meta.availableCommands?.map((c) => c.name) ?? [];
    expect(cmdNames).toContain("review");
    expect(cmdNames).toContain("compact");
    expect(cmdNames).not.toContain("sololab-mode");
    expect(cmdNames).not.toContain("gsap-core");

    const created = await client.newSession({
      cwd: dir,
      mcpServers: [
        { type: "http", name: "sololab_notes", url: "http://127.0.0.1:47821/mcp", headers: [] },
        { name: "github", command: "npx", args: ["-y", "srv"], env: [{ name: "TOK", value: "1" }] },
        { type: "sse", name: "legacy-sse", url: "http://example.com/sse", headers: [] } as never,
      ],
      systemPrompt: { mode: "append", content: [{ type: "text", text: "记住代码规范" }] },
      additionalDirectories: ["/extra-dir"],
    } as never);
    expect(created.sessionId).toBe("pi-sess-new-1");
    expect(created.modes).toEqual(clonePiModes("default"));

    // 验证环境变量、附加提示词和 CLI 参数准确传入 Pi 子进程
    const envRes = await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "__debug_env__" }],
    });
    expect(envRes.stopReason).toBe("end_turn");
    const envText = notifications
      .filter(
        (
          n,
        ): n is SessionNotification & {
          update: { sessionUpdate: "agent_message_chunk"; content: { type: "text"; text: string } };
        } => n.update.sessionUpdate === "agent_message_chunk",
      )
      .map((n) => n.update.content.text)
      .join("");
    const debugJson = JSON.parse(envText.replace(/^DEBUG:/, ""));
    expect(debugJson.argv).toContain("--approve");
    expect(debugJson.argv).toContain("-e");
    expect(debugJson.mcpServers).toEqual([
      { name: "sololab_notes", config: { url: "http://127.0.0.1:47821/mcp", exposure: "direct" } },
      {
        name: "github",
        config: { command: "npx", args: ["-y", "srv"], env: { TOK: "1" }, exposure: "direct" },
      },
    ]);
    expect(debugJson.appendSystemPrompt).toContain("记住代码规范");
    expect(debugJson.appendSystemPrompt).toContain("/extra-dir");

    // 测流式 thought / edit diff / U+2028/U+2029 / 非重叠 outputTokens + thoughtTokens / costUsd
    notifications.length = 0;
    const promptRes = await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "__edit__ __unicode_sep__" }],
    });
    expect(promptRes.stopReason).toBe("end_turn");
    expect(promptRes.usage).toEqual({
      inputTokens: 1000,
      outputTokens: 150,
      cachedReadTokens: 400,
      cachedWriteTokens: 50,
      thoughtTokens: 100,
      totalTokens: 1700,
    });
    expect(promptRes._meta).toEqual({
      costUsd: 0.0042,
      modelId: "deepseek/deepseek-flash",
    });

    const msgText = notifications
      .filter(
        (
          n,
        ): n is SessionNotification & {
          update: { sessionUpdate: "agent_message_chunk"; content: { type: "text"; text: string } };
        } => n.update.sessionUpdate === "agent_message_chunk",
      )
      .map((n) => n.update.content.text)
      .join("");
    expect(msgText).toBe("第一段\u2028第二段\u2029第三段");

    const toolEnd = notifications.find(
      (n) => n.update.sessionUpdate === "tool_call_update" && n.update.status === "completed",
    );
    expect(toolEnd?.update).toMatchObject({
      sessionUpdate: "tool_call_update",
      toolCallId: "tc-edit-1",
      kind: "edit",
      locations: [{ path: join(dir, "src/app.ts"), line: 3 }],
      content: [
        { type: "diff", path: join(dir, "src/app.ts"), oldText: "oldVal", newText: "newVal" },
      ],
    });

    const usageNotif = [...notifications]
      .reverse()
      .find((n) => n.update.sessionUpdate === "usage_update");
    expect(usageNotif?.update).toMatchObject({
      sessionUpdate: "usage_update",
      used: 2150,
      size: 128000,
      cost: { amount: 0.0042, currency: "USD" },
    });
  });

  it("支持配置与模式切换、权限审批、/compact、cancel、auth_required 与 list/load/fork/close", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-pi-full-"));
    const sessionsDir = join(dir, "sessions");
    const extensionDir = join(dir, "ext");
    const diskSessionFile = join(sessionsDir, "--proj--", "disk-sess-1.jsonl");

    writeJsonl(diskSessionFile, [
      {
        type: "session",
        version: 3,
        id: "disk-sess-1",
        timestamp: "2026-12-05T08:00:00.000Z",
        cwd: dir,
      },
      {
        type: "message",
        id: "d-u1",
        parentId: null,
        timestamp: "2026-12-05T08:01:00.000Z",
        message: { role: "user", content: "磁盘历史问题", timestamp: 5000 },
      },
      {
        type: "message",
        id: "d-a1",
        parentId: "d-u1",
        timestamp: "2026-12-05T08:01:05.000Z",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "磁盘历史回答" }],
          timestamp: 6000,
        },
      },
    ]);

    let nextPermDecision: "allow" | "cancel" = "allow";
    const permissionPrompts: Array<{ toolName?: string; names: string[] }> = [];
    const { bridge, client, notifications } = createPiClient({
      sessionsDir,
      extensionDir,
      onPermission: async (req) => {
        permissionPrompts.push({
          toolName: (req.toolCall as { name?: string }).name,
          names: req.options.map((o) => o.name),
        });
        if (nextPermDecision === "allow") {
          return { outcome: { outcome: "selected", optionId: "allow_once" } };
        }
        return { outcome: { outcome: "cancelled" } };
      },
    });

    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakePiRpc],
      env: process.env,
    }));
    await client.initialize({
      protocolVersion: 1,
      clientInfo: { name: "sololab-test", title: "SoloLab", version: "1.0.0" },
    });

    const created = await client.newSession({ cwd: dir, mcpServers: [] });

    // 切换思考等级与模式
    const thoughtCfg = await client.setConfigOption({
      sessionId: created.sessionId,
      configId: "thought_level",
      value: "max",
    });
    expect(thoughtCfg.configOptions.find((o) => o.id === "thought_level")?.currentValue).toBe(
      "max",
    );

    await client.setMode({ sessionId: created.sessionId, modeId: "accept-edits" });
    expect(
      notifications.some(
        (n) =>
          n.update.sessionUpdate === "current_mode_update" &&
          n.update.currentModeId === "accept-edits",
      ),
    ).toBe(true);

    // 切换成无思考模型，configOptions 中 thought_level 自动收起
    const switchedModel = await client.setConfigOption({
      sessionId: created.sessionId,
      configId: "model",
      value: "anthropic/claude-opus-4-5",
    });
    expect(switchedModel.configOptions.some((o) => o.id === "thought_level")).toBe(false);

    // 权限审批：允许 & 取消
    notifications.length = 0;
    const permAllowRes = await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "__perm__" }],
    });
    expect(permAllowRes.stopReason).toBe("end_turn");
    expect(permissionPrompts[0]).toEqual({
      toolName: "bash",
      names: ["Allow once", "Allow always", "Reject once", "Reject always"],
    });
    expect(JSON.stringify(notifications)).toContain("已批准:allow_once");

    nextPermDecision = "cancel";
    notifications.length = 0;
    await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "__perm__" }],
    });
    expect(JSON.stringify(notifications)).toContain("已拦截:cancelled");

    // /compact 命令
    notifications.length = 0;
    const compactRes = await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "/compact 保留 API 决策" }],
    });
    expect(compactRes.stopReason).toBe("end_turn");
    expect(
      notifications.some(
        (n) => n.update.sessionUpdate === "compaction_update" && n.update.status === "completed",
      ),
    ).toBe(true);

    // session/cancel
    const slowPromise = client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "__slow__" }],
    });
    await new Promise((r) => setTimeout(r, 30));
    await client.cancel({ sessionId: created.sessionId });
    expect((await slowPromise).stopReason).toBe("cancelled");

    // auth_required -> -32000
    await expect(
      client.prompt({
        sessionId: created.sessionId,
        prompt: [{ type: "text", text: "__auth_error__" }],
      }),
    ).rejects.toSatisfy((err: unknown) => isAuthRequiredError(err));

    // list / load 磁盘会话重放 / fork / close
    const listed = await client.listSessions({ cwd: dir });
    expect(listed.sessions.some((s) => s.sessionId === "disk-sess-1")).toBe(true);

    notifications.length = 0;
    await client.loadSession({
      sessionId: "disk-sess-1",
      cwd: dir,
      mcpServers: [
        { type: "http", name: "sololab_notes", url: "http://127.0.0.1:47821/mcp", headers: [] },
      ],
    });
    expect(
      notifications.some(
        (n) =>
          n.update.sessionUpdate === "user_message_chunk" &&
          n.update.content.type === "text" &&
          n.update.content.text === "磁盘历史问题",
      ),
    ).toBe(true);

    const forked = await client.forkSession({ sessionId: "disk-sess-1", cwd: dir, mcpServers: [] });
    expect(forked.sessionId).toBe("disk-sess-1-fork");

    await client.closeSession({ sessionId: created.sessionId });
    await client.closeSession({ sessionId: forked.sessionId });
  });
});

describe("AgentCenter + Pi 预设集成", () => {
  it("通过 presetId = pi 自动实例化 PiAcpBridge 并完成连接、MCP 注入、对话与列表加载", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-center-pi-"));
    const sessionsDir = join(dir, "pi-sessions");
    const extensionDir = join(dir, "pi-ext");
    const configStore = new AgentConfigStore(join(dir, "agent-config.json"));
    await configStore.save({ activePresetId: "pi", enabledPresetIds: ["pi"] });

    writeJsonl(join(sessionsDir, "--repo--", "hist-1.jsonl"), [
      {
        type: "session",
        version: 3,
        id: "hist-1",
        timestamp: "2026-12-05T08:00:00.000Z",
        cwd: dir,
      },
      {
        type: "message",
        id: "hu1",
        parentId: null,
        timestamp: "2026-12-05T08:01:00.000Z",
        message: { role: "user", content: "历史会话标题", timestamp: 1000 },
      },
    ]);

    const usageStore = new UsageStore(dir);
    cleanups.push(() => usageStore.close());
    const tracker = new UsageTracker(usageStore);

    const center = new AgentCenter({
      config: configStore,
      clientInfo: { name: "sololab-test", title: "SoloLab", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      usageTracker: tracker,
      piExtensionDir: extensionDir,
      piSessionsDir: sessionsDir,
      getNotesMcpUrl: async () => "http://127.0.0.1:47821/mcp",
      getMemoryPrompt: () => "全局记忆：优先中文回复",
      launchOverride: async () => ({
        bin: process.execPath,
        args: [fakePiRpc],
        env: process.env,
      }),
    });
    cleanups.push(() => center.shutdown());

    const events: AgentEvent[] = [];
    center.subscribe((e) => events.push(e));

    const conn = await center.connect("pi");
    expect(conn.activePreset.id).toBe("pi");
    expect(conn.agentInfo?.name).toBe("pi");
    const piAgent = conn.agents.find((a) => a.presetId === "pi");
    expect(piAgent?.initialConfigOptions?.some((o) => o.id === "model")).toBe(true);
    expect(piAgent?.initialModes?.availableModes.map((m) => m.id)).toEqual([
      "default",
      "accept-edits",
      "auto",
      "plan",
    ]);

    const created = await center.newSession({ cwd: dir, presetId: "pi" });
    expect(created.sessionId).toBe("pi-sess-new-1");

    const promptRes = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "__debug_env__" }],
    });
    expect(promptRes.stopReason).toBe("end_turn");

    const text = events
      .filter(
        (e) =>
          e.kind === "sessionUpdate" &&
          e.notification.update.sessionUpdate === "agent_message_chunk",
      )
      .map((e) =>
        e.kind === "sessionUpdate" &&
        e.notification.update.sessionUpdate === "agent_message_chunk" &&
        e.notification.update.content.type === "text"
          ? e.notification.update.content.text
          : "",
      )
      .join("");
    expect(text).toContain("sololab_notes");
    expect(text).toContain("全局记忆：优先中文回复");

    const listed = await center.listSessions({ presetId: "pi", cwd: dir });
    expect(listed.sessions.map((s) => s.sessionId)).toContain("hist-1");

    events.length = 0;
    await center.loadSession({ sessionId: "hist-1", cwd: dir, presetId: "pi" });
    expect(
      events.some(
        (e) =>
          e.kind === "sessionUpdate" &&
          e.notification.update.sessionUpdate === "user_message_chunk",
      ),
    ).toBe(true);

    // 物理删除 hist-1：停掉对应 pi rpc 进程并从磁盘移除 .jsonl，再次列出不再出现
    const histFile = (await findPiSessionFile("hist-1", sessionsDir))?.sessionFile;
    expect(histFile && existsSync(histFile)).toBe(true);
    const deleteRes = await center.deleteSession({ sessionId: "hist-1", presetId: "pi" });
    expect(deleteRes).toEqual({ mode: "deleted" });
    expect(histFile && existsSync(histFile)).toBe(false);
    const listedAfterDelete = await center.listSessions({ presetId: "pi", cwd: dir });
    expect(listedAfterDelete.sessions.map((s) => s.sessionId)).not.toContain("hist-1");
  });
});
