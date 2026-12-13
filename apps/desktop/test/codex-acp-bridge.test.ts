import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AcpClient,
  type AgentEvent,
  isAuthRequiredError,
  type SessionNotification,
} from "@sololab/agent-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { AgentCenter } from "../src/main/agent-center.ts";
import { AgentConfigStore } from "../src/main/agent-config.ts";
import { CodexAcpBridge, cloneCodexModes } from "../src/main/codex-acp-bridge.ts";
import {
  buildCodexDeveloperInstructions,
  convertAcpMcpServersToCodexConfig,
  convertPromptBlocksToCodex,
  describeCodexCommand,
  describeCodexFileChanges,
  mapCodexModeToPolicies,
  mapCodexPlanSteps,
  parseCodexUserInputAnswers,
  replayCodexTurns,
} from "../src/main/codex-items.ts";
import { ThreadOrigins } from "../src/main/thread-origins.ts";
import { UsageStore } from "../src/main/usage-store.ts";
import { UsageTracker } from "../src/main/usage-tracker.ts";

const fakeCodexBin = join(import.meta.dirname, "fixtures", "fake-codex-app-server.mjs");

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

function createCodexClient(options?: {
  onPermission?: Parameters<AcpClient["onPermissionRequest"]>[0];
  modelCatalogTtlMs?: number;
}) {
  const notifications: SessionNotification[] = [];
  const messageListeners = new Set<(line: string) => void>();
  const closeListeners = new Set<(reason: string) => void>();

  const bridge = new CodexAcpBridge({
    onMessage: (line) => {
      for (const listener of messageListeners) listener(line);
    },
    onClose: (reason) => {
      for (const listener of closeListeners) listener(reason);
    },
    clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "3.1.1" },
    ...(options?.modelCatalogTtlMs !== undefined
      ? { modelCatalogTtlMs: options.modelCatalogTtlMs }
      : {}),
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
  if (options?.onPermission) {
    client.onPermissionRequest(options.onPermission);
  }

  cleanups.push(async () => {
    await bridge.shutdown();
    client.close();
  });

  return { bridge, client, notifications };
}

describe("codex-items 纯函数转换", () => {
  it("将 ACP MCP 服务器转换为单会话 config 点分覆写，跳过 sse 与 acp", () => {
    const { config } = convertAcpMcpServersToCodexConfig([
      {
        type: "http",
        name: "sololab_notes",
        url: "http://127.0.0.1:4321/mcp",
        headers: [{ name: "Authorization", value: "Bearer tok" }],
      },
      {
        name: "my.stdio server",
        command: "npx",
        args: ["-y", "demo-mcp"],
        env: [{ name: "API_KEY", value: "secret" }],
      },
      { type: "sse", name: "legacy-sse", url: "http://127.0.0.1:5000/sse", headers: [] },
      { type: "acp", name: "skip-acp" },
    ]);

    expect(config).toEqual({
      "mcp_servers.sololab_notes": {
        url: "http://127.0.0.1:4321/mcp",
        http_headers: { Authorization: "Bearer tok" },
      },
      "mcp_servers.my_stdio_server": {
        command: "npx",
        args: ["-y", "demo-mcp"],
        env: { API_KEY: "secret" },
      },
    });
  });

  it("转换文本、Base64 图片、嵌入式资源与资源链接到 Codex UserInput", () => {
    const { inputs, plainText } = convertPromptBlocksToCodex([
      { type: "text", text: "请看这张截图" },
      { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" },
      { type: "resource", resource: { uri: "file:///a.ts", text: "const x = 1;" } },
      { type: "resource_link", uri: "https://example.com", name: "文档" },
    ]);

    expect(inputs).toEqual([
      { type: "text", text: "请看这张截图", text_elements: [] },
      { type: "image", url: "data:image/png;base64,iVBORw0KGgo=" },
      { type: "text", text: "[file:///a.ts]\nconst x = 1;", text_elements: [] },
      { type: "text", text: "[资源: 文档 (https://example.com)]", text_elements: [] },
    ]);
    expect(plainText).toContain("请看这张截图");
    expect(plainText).toContain("[file:///a.ts]");
  });

  it("四档模式准确映射到审批策略、沙箱和 Plan 协作模式", () => {
    expect(mapCodexModeToPolicies("default", ["/extra"])).toEqual({
      approvalPolicy: "on-request",
      sandbox: "workspace-write",
      sandboxPolicy: {
        type: "workspaceWrite",
        writableRoots: ["/extra"],
        networkAccess: false,
        excludeTmpdirEnvVar: false,
        excludeSlashTmp: false,
      },
      collaborationModeKind: "default",
      autoApproveFileChanges: false,
    });
    expect(mapCodexModeToPolicies("accept-edits").autoApproveFileChanges).toBe(true);
    expect(mapCodexModeToPolicies("auto")).toEqual({
      approvalPolicy: "never",
      sandbox: "danger-full-access",
      sandboxPolicy: { type: "dangerFullAccess" },
      collaborationModeKind: "default",
      autoApproveFileChanges: true,
    });
    expect(mapCodexModeToPolicies("plan")).toEqual({
      approvalPolicy: "on-request",
      sandbox: "read-only",
      sandboxPolicy: { type: "readOnly", networkAccess: false },
      collaborationModeKind: "plan",
      autoApproveFileChanges: false,
    });
  });

  it("识别命令动作类别、文件 Diff、Plan 步骤与系统指令拼装", () => {
    const readCmd = describeCodexCommand(
      "cat src/index.ts",
      [{ type: "read", command: "cat src/index.ts", name: "index.ts", path: "src/index.ts" }],
      "/repo",
    );
    expect(readCmd.kind).toBe("read");
    expect(readCmd.locations).toEqual([{ path: "/repo/src/index.ts" }]);

    const fc = describeCodexFileChanges(
      [
        { path: "a.ts", kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-a\n+b" },
        { path: "b.ts", kind: { type: "add" }, diff: "+hello" },
      ],
      "/repo",
    );
    expect(fc.locations).toEqual([{ path: "/repo/a.ts" }, { path: "/repo/b.ts" }]);
    expect(fc.content).toHaveLength(2);

    expect(
      mapCodexPlanSteps([
        { step: "第一步", status: "completed" },
        { step: "第二步", status: "inProgress" },
        { step: "第三步", status: "pending" },
      ]),
    ).toEqual([
      { content: "第一步", priority: "medium", status: "completed" },
      { content: "第二步", priority: "medium", status: "in_progress" },
      { content: "第三步", priority: "medium", status: "pending" },
    ]);

    const devInstructions = buildCodexDeveloperInstructions(
      { content: [{ type: "text", text: "记住代码规范" }] },
      ["/tmp/extra"],
    );
    expect(devInstructions).toContain("记住代码规范");
    expect(devInstructions).toContain("/tmp/extra");
  });

  it("支持历史轮次重放与前端问卷回答解析（含手打自由文本兜底）", () => {
    const replayed = replayCodexTurns(
      [
        {
          id: "t1",
          startedAt: 1733900000,
          items: [
            {
              type: "userMessage",
              id: "u1",
              content: [{ type: "text", text: "你好" }],
            },
            {
              type: "reasoning",
              id: "r1",
              summary: ["思考摘要"],
              content: [],
            },
            {
              type: "contextCompaction",
              id: "cc1",
            },
            {
              type: "agentMessage",
              id: "a1",
              text: "你好！",
              questions: [
                { id: "q1", header: "方向", question: "选哪个？", options: [{ label: "A" }] },
              ],
            },
          ],
        },
      ],
      "/repo",
    );

    expect(replayed.map((item) => item.update.sessionUpdate)).toEqual([
      "user_message_chunk",
      "agent_thought_chunk",
      "compaction_update",
      "agent_message_chunk",
      "tool_call",
    ]);

    const questions = [
      {
        id: "q1",
        header: "目标方案",
        question: "选择哪一种存储？",
        options: [{ label: "SQLite" }, { label: "JSON 文件" }],
      },
      {
        id: "q2",
        header: "清理旧数据",
        question: "是否清理旧缓存？",
        options: [{ label: "是" }, { label: "否" }],
      },
    ];
    expect(
      parseCodexUserInputAnswers(
        "目标方案：选择哪一种存储？\nSQLite、JSON 文件\n\n清理旧数据：是否清理旧缓存？\n是",
        questions,
      ),
    ).toEqual({
      q1: { answers: ["SQLite", "JSON 文件"] },
      q2: { answers: ["是"] },
    });

    expect(parseCodexUserInputAnswers("就用 SQLite 吧", questions.slice(0, 1))).toEqual({
      q1: { answers: ["就用 SQLite 吧"] },
    });
  });
});

describe("CodexAcpBridge 协议桥接与集成", () => {
  it("完成 initialize 握手并返回模型目录、每模型思考档位与内置斜杠命令", async () => {
    const { bridge, client } = createCodexClient();
    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakeCodexBin],
    }));

    const init = await client.initialize({
      clientInfo: { name: "sololab-test", version: "3.1.1" },
      clientCapabilities: { subagents: {} },
    });

    expect(init.agentInfo?.name).toBe("codex");
    expect(init.agentInfo?.version).toBe("0.174.0-fake");
    expect(init.agentCapabilities?.loadSession).toBe(true);
    expect(init.agentCapabilities?.mcpCapabilities?.http).toBe(true);

    const meta = init._meta as {
      modelState?: {
        currentModelId: string;
        availableModels: Array<{ modelId: string; _meta?: { reasoningEfforts?: unknown[] } }>;
      };
      availableCommands?: Array<{ name: string }>;
    };
    expect(meta.modelState?.currentModelId).toBe("gpt-6.2-sol");
    // 隐藏模型应被过滤，只保留 2 个公开模型
    expect(meta.modelState?.availableModels.map((m) => m.modelId)).toEqual([
      "gpt-6.2-sol",
      "gpt-5.5",
    ]);
    expect(meta.modelState?.availableModels[0]?._meta?.reasoningEfforts).toHaveLength(6);
    expect(meta.modelState?.availableModels[1]?._meta?.reasoningEfforts).toHaveLength(4);
    expect(meta.availableCommands?.map((c) => c.name)).toEqual(["compact", "review"]);
  });

  it("支持会话新建、动态 MCP 注入、完整流式事件、Token 拆解与配置/模式切换", async () => {
    const { bridge, client, notifications } = createCodexClient();
    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakeCodexBin],
    }));
    await client.initialize({
      clientInfo: { name: "sololab-test", version: "3.1.1" },
      clientCapabilities: {},
    });

    const created = await client.newSession({
      cwd: "/repo/demo",
      additionalDirectories: ["/repo/shared"],
      mcpServers: [
        { type: "http", name: "sololab_notes", url: "http://127.0.0.1:9001/mcp", headers: [] },
      ],
      systemPrompt: {
        mode: "append",
        content: [{ type: "text", text: "优先输出中文" }],
      },
    });

    expect(created.sessionId).toBe("thread-1");
    expect(created.modes?.currentModeId).toBe("default");

    const promptRes = await client.prompt({
      sessionId: created.sessionId,
      prompt: [
        { type: "text", text: "inspect-state" },
        { type: "image", mimeType: "image/png", data: "AAAA" },
      ],
    });

    expect(promptRes.stopReason).toBe("end_turn");
    // 非重叠拆解：1000-400=600 input，400 cachedRead，500-200=300 output，200 thought
    expect(promptRes.usage).toEqual({
      inputTokens: 600,
      cachedReadTokens: 400,
      cachedWriteTokens: 0,
      outputTokens: 300,
      thoughtTokens: 200,
      totalTokens: 1500,
    });

    const updateTypes = notifications.map((n) => n.update.sessionUpdate);
    expect(updateTypes).toContain("agent_thought_chunk");
    expect(updateTypes).toContain("plan");
    expect(updateTypes).toContain("tool_call");
    expect(updateTypes).toContain("tool_call_update");
    expect(updateTypes).toContain("agent_message_chunk");
    expect(updateTypes).toContain("usage_update");

    const replyChunks = notifications
      .filter((n) => n.update.sessionUpdate === "agent_message_chunk")
      .map((n) =>
        n.update.sessionUpdate === "agent_message_chunk" && n.update.content.type === "text"
          ? n.update.content.text
          : "",
      )
      .join("");
    const inspected = JSON.parse(replyChunks) as Record<string, unknown>;
    expect(inspected.model).toBe("gpt-6.2-sol");
    expect(inspected.effort).toBe("medium");
    expect(inspected.approvalPolicy).toBe("on-request");
    expect(inspected.sandboxType).toBe("workspaceWrite");
    expect(inspected.collabMode).toBeNull();
    expect(inspected.configKeys).toEqual([
      "mcp_servers.sololab_notes",
      "sandbox_workspace_write.writable_roots",
    ]);
    expect(inspected.developerInstructions).toContain("优先输出中文");
    expect(inspected.imageCount).toBe(1);

    // 切换思考强度为 ultra，再切到只支持到 xhigh 的 gpt-5.5，应自动裁剪回默认 medium
    await client.setConfigOption({
      sessionId: created.sessionId,
      configId: "thought_level",
      value: "ultra",
    });
    const afterSwitchModel = await client.setConfigOption({
      sessionId: created.sessionId,
      configId: "model",
      value: "gpt-5.5",
    });
    const thoughtOpt = afterSwitchModel.configOptions.find((o) => o.id === "thought_level");
    expect(thoughtOpt?.type).toBe("select");
    if (thoughtOpt?.type === "select") {
      expect(thoughtOpt.currentValue).toBe("medium");
      expect(thoughtOpt.options).toHaveLength(4);
    }

    // 切换到 plan 模式再发消息，确认携带 readOnly + collaborationMode: plan
    await client.setMode({ sessionId: created.sessionId, modeId: "plan" });
    notifications.length = 0;
    await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "inspect-state" }],
    });
    const planInspected = JSON.parse(
      notifications
        .filter((n) => n.update.sessionUpdate === "agent_message_chunk")
        .map((n) =>
          n.update.sessionUpdate === "agent_message_chunk" && n.update.content.type === "text"
            ? n.update.content.text
            : "",
        )
        .join(""),
    ) as Record<string, unknown>;
    expect(planInspected.sandboxType).toBe("readOnly");
    expect(planInspected.collabMode).toBe("plan");

    // 切到 auto 模式：never + dangerFullAccess，且显式退出 plan（collabMode: default）
    await client.setMode({ sessionId: created.sessionId, modeId: "auto" });
    notifications.length = 0;
    await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "inspect-state" }],
    });
    const autoInspected = JSON.parse(
      notifications
        .filter((n) => n.update.sessionUpdate === "agent_message_chunk")
        .map((n) =>
          n.update.sessionUpdate === "agent_message_chunk" && n.update.content.type === "text"
            ? n.update.content.text
            : "",
        )
        .join(""),
    ) as Record<string, unknown>;
    expect(autoInspected.approvalPolicy).toBe("never");
    expect(autoInspected.sandboxType).toBe("dangerFullAccess");
    expect(autoInspected.collabMode).toBe("default");
  });

  it("桥接命令/文件审批请求，且 accept-edits 模式自动放行文件改动", async () => {
    const seenPermissions: string[] = [];
    const { bridge, client, notifications } = createCodexClient({
      onPermission: async (req) => {
        seenPermissions.push(req.toolCall.name ?? req.toolCall.toolCallId);
        return { outcome: { outcome: "selected", optionId: "allow_always" } };
      },
    });
    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakeCodexBin],
    }));
    await client.initialize({
      clientInfo: { name: "sololab-test", version: "3.1.1" },
      clientCapabilities: {},
    });
    const created = await client.newSession({ cwd: "/repo/demo", mcpServers: [] });

    // 命令审批：选择 allow_always 时带上 proposedExecpolicyAmendment
    await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "ask-cmd-approval" }],
    });
    const cmdReply = notifications
      .filter((n) => n.update.sessionUpdate === "agent_message_chunk")
      .map((n) =>
        n.update.sessionUpdate === "agent_message_chunk" && n.update.content.type === "text"
          ? n.update.content.text
          : "",
      )
      .join("");
    expect(cmdReply).toContain("acceptWithExecpolicyAmendment");
    expect(seenPermissions).toHaveLength(1);

    // 切到 accept-edits 后，文件改动审批直接自动放行，不再弹客户端审批
    await client.setMode({ sessionId: created.sessionId, modeId: "accept-edits" });
    notifications.length = 0;
    await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "ask-file-approval" }],
    });
    const fileReply = notifications
      .filter((n) => n.update.sessionUpdate === "agent_message_chunk")
      .map((n) =>
        n.update.sessionUpdate === "agent_message_chunk" && n.update.content.type === "text"
          ? n.update.content.text
          : "",
      )
      .join("");
    expect(fileReply).toBe("FILE_DECISION:accept");
    expect(seenPermissions).toHaveLength(1);
  });

  it("支持阻塞式 request_user_input 暂停-恢复桥接，复刻前端问卷提交链路", async () => {
    const { bridge, client, notifications } = createCodexClient();
    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakeCodexBin],
    }));
    await client.initialize({
      clientInfo: { name: "sololab-test", version: "3.1.1" },
      clientCapabilities: {},
    });
    const created = await client.newSession({ cwd: "/repo/demo", mcpServers: [] });

    // 第 1 轮：Codex 发起阻塞式 requestUserInput，桥接层发出 tool_call 并提前结束本次 prompt 解锁前端问卷
    const firstRes = await client.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "ask-user-input" }],
    });
    expect(firstRes.stopReason).toBe("end_turn");
    const qToolCall = notifications.find(
      (n) => n.update.sessionUpdate === "tool_call" && n.update.name === "request_user_input",
    );
    expect(qToolCall).toBeDefined();

    // 第 2 轮：前端问卷提交格式化答案，桥接层回传给 Codex 并继续等待原 turn 完成
    notifications.length = 0;
    const secondRes = await client.prompt({
      sessionId: created.sessionId,
      prompt: [
        {
          type: "text",
          text: "目标方案：选择哪一种存储？\nSQLite\n\n清理旧数据：是否清理旧缓存？\n否",
        },
      ],
    });
    expect(secondRes.stopReason).toBe("end_turn");
    const answerEcho = notifications
      .filter((n) => n.update.sessionUpdate === "agent_message_chunk")
      .map((n) =>
        n.update.sessionUpdate === "agent_message_chunk" && n.update.content.type === "text"
          ? n.update.content.text
          : "",
      )
      .join("");
    expect(answerEcho).toContain('"q1":{"answers":["SQLite"]}');
    expect(answerEcho).toContain('"q2":{"answers":["否"]}');
  });

  it("支持 /compact、/review、session/cancel、历史会话加载/分叉/关闭与未登录鉴权错误", async () => {
    const { bridge, client, notifications } = createCodexClient();
    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakeCodexBin],
    }));
    await client.initialize({
      clientInfo: { name: "sololab-test", version: "3.1.1" },
      clientCapabilities: {},
    });

    // 1. 列出历史会话并 load 回放
    const listed = await client.listSessions({ cwd: "/repo/demo" });
    expect(listed.sessions.map((s) => s.sessionId)).toContain("hist-thread-1");
    notifications.length = 0;
    await client.loadSession({ sessionId: "hist-thread-1", cwd: "/repo/demo", mcpServers: [] });
    expect(notifications.map((n) => n.update.sessionUpdate)).toEqual(
      expect.arrayContaining([
        "user_message_chunk",
        "agent_thought_chunk",
        "tool_call",
        "agent_message_chunk",
        "available_commands_update",
      ]),
    );

    // 2. 分叉会话
    const forked = await client.forkSession({
      sessionId: "hist-thread-1",
      cwd: "/repo/demo",
      mcpServers: [],
    });
    expect(forked.sessionId).toMatch(/^thread-fork-/);

    // 3. /compact 与 /review
    notifications.length = 0;
    const compactRes = await client.prompt({
      sessionId: forked.sessionId,
      prompt: [{ type: "text", text: "/compact" }],
    });
    expect(compactRes.stopReason).toBe("end_turn");
    expect(notifications.some((n) => n.update.sessionUpdate === "compaction_update")).toBe(true);

    notifications.length = 0;
    const reviewRes = await client.prompt({
      sessionId: forked.sessionId,
      prompt: [{ type: "text", text: "/review 检查错误处理" }],
    });
    expect(reviewRes.stopReason).toBe("end_turn");
    expect(
      notifications.some(
        (n) =>
          n.update.sessionUpdate === "agent_message_chunk" &&
          n.update.content.type === "text" &&
          n.update.content.text.includes("审查完成（检查错误处理）"),
      ),
    ).toBe(true);

    // 4. cancel 中断
    const slowPromise = client.prompt({
      sessionId: forked.sessionId,
      prompt: [{ type: "text", text: "slow-cancel" }],
    });
    await new Promise((r) => setTimeout(r, 40));
    await client.cancel({ sessionId: forked.sessionId });
    const cancelledRes = await slowPromise;
    expect(cancelledRes.stopReason).toBe("cancelled");

    // 5. 未登录错误 → ACP_AUTH_REQUIRED_CODE (-32000)
    await expect(
      client.prompt({
        sessionId: forked.sessionId,
        prompt: [{ type: "text", text: "auth-error" }],
      }),
    ).rejects.toSatisfy((err: unknown) => isAuthRequiredError(err));

    // 6. 关闭会话
    await client.closeSession({ sessionId: forked.sessionId });
  });

  it("收到全局 account/updated 后自动重拉 model/list，收敛活跃会话与新建会话的模型选项", async () => {
    const { bridge, client, notifications } = createCodexClient({ modelCatalogTtlMs: 0 });
    await bridge.start(async () => ({
      bin: process.execPath,
      args: [fakeCodexBin],
    }));
    await client.initialize({
      clientInfo: { name: "sololab-test", version: "3.1.1" },
      clientCapabilities: {},
    });

    const session = await client.newSession({ cwd: "/repo/demo", mcpServers: [] });
    await client.setConfigOption({
      sessionId: session.sessionId,
      configId: "model",
      value: "gpt-5.5",
    });

    notifications.length = 0;
    await client.prompt({
      sessionId: session.sessionId,
      prompt: [{ type: "text", text: "switch-free-plan" }],
    });

    // 等异步 account/updated 触发的 model/list 刷新并推送 config_option_update
    await new Promise((r) => setTimeout(r, 80));

    const cfgUpdate = notifications
      .filter((n) => n.update.sessionUpdate === "config_option_update")
      .at(-1);
    expect(cfgUpdate).toBeDefined();
    if (cfgUpdate?.update.sessionUpdate === "config_option_update") {
      const modelOpt = cfgUpdate.update.configOptions.find((o) => o.id === "model");
      expect(modelOpt?.type).toBe("select");
      if (modelOpt?.type === "select") {
        expect(modelOpt.currentValue).toBe("gpt-6-luna");
        expect(modelOpt.options.map((o) => ("value" in o ? o.value : ""))).toEqual(["gpt-6-luna"]);
      }
    }

    // 新建会话也自动拿到最新 1 个免费套餐模型
    const fresh = await client.newSession({ cwd: "/repo/demo", mcpServers: [] });
    const freshModelOpt = fresh.configOptions?.find((o) => o.id === "model");
    expect(freshModelOpt?.type).toBe("select");
    if (freshModelOpt?.type === "select") {
      expect(freshModelOpt.currentValue).toBe("gpt-6-luna");
      expect(freshModelOpt.options.map((o) => ("value" in o ? o.value : ""))).toEqual([
        "gpt-6-luna",
      ]);
    }
  });

  it("端到端接入 AgentCenter：自动启用 CodexAcpBridge、草稿模式、用量统计与清理旧 codex-acp 覆写", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-codex-center-"));
    const cfgPath = join(dir, "agent-config.json");
    // 写入旧版曾残留的 codex-acp 覆写，验证加载时自动清理回官方 codex
    writeFileSync(
      cfgPath,
      JSON.stringify({
        activePresetId: "codex",
        enabledPresetIds: ["codex"],
        overrides: { codex: { command: "codex-acp" } },
        custom: { command: "", args: [] },
      }),
    );

    const store = new AgentConfigStore(cfgPath);
    const loadedCfg = await store.load();
    expect(loadedCfg.activePreset.command).toBe("codex");
    expect(loadedCfg.config.overrides?.codex).toBeUndefined();

    const usageStore = new UsageStore(join(dir, "usage.db"));
    const usageTracker = new UsageTracker(usageStore);
    const events: AgentEvent[] = [];
    const center = new AgentCenter({
      config: store,
      clientInfo: { name: "sololab", title: "SoloLab", version: "3.1.1" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      usageTracker,
      getNotesMcpUrl: async () => "http://127.0.0.1:9999/mcp",
      launchOverride: async () => ({
        bin: process.execPath,
        args: [fakeCodexBin],
      }),
    });
    center.subscribe((event) => events.push(event));
    cleanups.push(async () => {
      await center.shutdown();
      usageStore.close();
    });

    const connected = await center.connect("codex");
    const codexStatus = connected.agents.find((a) => a.presetId === "codex");
    expect(codexStatus?.state).toBe("ready");
    expect(codexStatus?.initialModes).toEqual(cloneCodexModes("default"));
    expect(codexStatus?.initialConfigOptions?.some((o) => o.id === "model")).toBe(true);

    const session = await center.newSession({ presetId: "codex", cwd: dir });
    expect(session.presetId).toBe("codex");

    const reply = await center.prompt({
      presetId: "codex",
      sessionId: session.sessionId,
      prompt: [{ type: "text", text: "你好 Codex" }],
    });
    expect(reply.stopReason).toBe("end_turn");

    const summary = usageStore.summary("all");
    expect(summary.requests).toBe(1);
    expect(summary.totalTokens).toBe(1500);
    expect(summary.byPreset[0]?.presetId).toBe("codex");
    expect(events.some((e) => e.kind === "sessionUpdate" && e.presetId === "codex")).toBe(true);

    // 删除 Codex 会话：走 thread/delete 物理删除，列表不再出现且历史用量统计完整保留
    const delRes = await center.deleteSession({ presetId: "codex", sessionId: session.sessionId });
    expect(delRes).toEqual({ mode: "deleted" });
    const afterList = await center.listSessions({ presetId: "codex" });
    expect(afterList.sessions.map((item) => item.sessionId)).not.toContain(session.sessionId);
    const summaryAfterDelete = usageStore.summary("all");
    expect(summaryAfterDelete.requests).toBe(1);
    expect(summaryAfterDelete.totalTokens).toBe(1500);
  });

  it("probe 可通过可执行假 codex CLI 探测版本", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-codex-probe-"));
    const binDir = join(dir, "bin");
    const fakeBin = join(binDir, "codex");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(binDir, { recursive: true });
    writeFileSync(fakeBin, '#!/bin/sh\necho "codex-cli 0.174.0"\n');
    chmodSync(fakeBin, 0o755);

    const store = new AgentConfigStore(join(dir, "agent-config.json"), {
      env: () => ({ PATH: binDir }),
    });
    const probe = await store.probe("codex");
    expect(probe.installed).toBe(true);
    expect(probe.version).toBe("codex-cli 0.174.0");
  });
});
