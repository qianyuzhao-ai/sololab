import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgentEvent, isAuthRequiredError, serializeAgentError } from "@sololab/agent-protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentEventBatcher } from "../src/main/agent-batcher.ts";
import {
  AgentCenter,
  extractInitialConfigOptions,
  isAutoApprovalMode,
  isMcpToolCall,
  isMemoryMcpToolCall,
} from "../src/main/agent-center.ts";
import { AgentConfigStore } from "../src/main/agent-config.ts";
import { AgentSessionsStateStore } from "../src/main/agent-sessions-state.ts";
import { SessionPastedImagesStore } from "../src/main/session-pasted-images.ts";
import { ThreadOrigins } from "../src/main/thread-origins.ts";
import { unwrapAgentOutcome } from "../src/shared/agent.ts";

const fakeAcpServer = join(import.meta.dirname, "fixtures", "fake-acp-server.mjs");
const centers: AgentCenter[] = [];

function makeCenter(
  options: {
    restartDelaysMs?: number[];
    notesMcpUrl?: string;
    memoryMcpUrl?: string;
    canvasMcpUrl?: string;
    browserMcpUrl?: string;
    getMemoryPrompt?: () => string;
  } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "sololab-agent-center-"));
  const originsFile = join(dir, "origins.json");
  const configFile = join(dir, "agent-config.json");
  let launches = 0;

  const center = new AgentCenter({
    config: new AgentConfigStore(configFile),
    clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
    origins: new ThreadOrigins(originsFile),
    getNotesMcpUrl: async () => options.notesMcpUrl,
    getMemoryMcpUrl: async () => options.memoryMcpUrl,
    getCanvasMcpUrl: async () => options.canvasMcpUrl,
    getBrowserMcpUrl: async () => options.browserMcpUrl,
    getMemoryPrompt: options.getMemoryPrompt,
    launchOverride: async () => {
      launches += 1;
      return { bin: process.execPath, args: [fakeAcpServer] };
    },
    restartDelaysMs: options.restartDelaysMs ?? [10, 10],
  });
  centers.push(center);

  const events: AgentEvent[] = [];
  center.subscribe((event) => events.push(event));
  return { center, events, dir, originsFile, launches: () => launches };
}

async function until(check: () => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("等待超时");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

afterEach(async () => {
  await Promise.all(centers.splice(0).map((center) => center.shutdown()));
});

describe("AgentCenter", () => {
  it("完成握手、自动挂载 sololab_notes MCP、记录 ThreadOrigins、支持完整会话 RPC 与本地图片", async () => {
    const { center, events, dir, originsFile } = makeCenter({
      notesMcpUrl: "http://127.0.0.1:47822/mcp",
    });

    const [c1, c2] = await Promise.all([center.connect(), center.connect()]);
    expect(c1.agentInfo?.name).toBe("Fake ACP Server");
    expect(c2.agentInfo?.name).toBe("Fake ACP Server");

    const status = await center.status();
    expect(status.state).toBe("ready");
    expect(status.notesMcp).toEqual({
      name: "sololab_notes",
      running: true,
      url: "http://127.0.0.1:47822/mcp",
    });

    const created = await center.newSession({ cwd: "/repo-a" });
    expect(created.sessionId).toBe("s1");
    expect(created.cwd).toBe("/repo-a");
    expect((created._meta as { mcpServers?: unknown[] } | undefined)?.mcpServers).toEqual([
      {
        type: "http",
        name: "sololab_notes",
        url: "http://127.0.0.1:47822/mcp",
        headers: [],
      },
    ]);
    expect(JSON.parse(readFileSync(originsFile, "utf8")).s1.origin).toBe("user");

    // 写入一张本地假 PNG，验证 localImage 自动转成 ACP image base64 块
    const imgPath = join(dir, "shot.png");
    writeFileSync(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const promptRes = await center.prompt({
      sessionId: "s1",
      prompt: [
        { type: "text", text: "看看这张图" },
        { type: "localImage", path: imgPath },
      ],
    });
    expect(promptRes.stopReason).toBe("end_turn");
    expect(
      events.some(
        (e) =>
          e.kind === "sessionUpdate" &&
          e.notification.update.sessionUpdate === "agent_message_chunk" &&
          e.notification.update.content.type === "text" &&
          e.notification.update.content.text.includes("image:image/png:"),
      ),
    ).toBe(true);

    // listSessions / loadSession（带历史重放）/ forkSession / setConfigOption / setMode / closeSession
    const listed = await center.listSessions({ cwd: "/repo-a" });
    expect(listed.sessions.map((s) => s.sessionId)).toEqual(["s1"]);

    events.length = 0;
    await center.loadSession({ sessionId: "s1", cwd: "/repo-a" });
    expect(
      events.some(
        (e) =>
          e.kind === "sessionUpdate" &&
          e.notification.update.sessionUpdate === "user_message_chunk",
      ),
    ).toBe(true);

    const forked = await center.forkSession({ sessionId: "s1", cwd: "/repo-a" }, "agent");
    expect(forked.sessionId).toBe("s2");
    expect(JSON.parse(readFileSync(originsFile, "utf8")).s2.origin).toBe("agent");

    const cfgRes = await center.setConfigOption({
      sessionId: "s1",
      configId: "model",
      value: "claude-sonnet-5.5",
    });
    expect(cfgRes.configOptions[0]?.currentValue).toBe("claude-sonnet-5.5");

    await center.setMode({ sessionId: "s1", modeId: "plan" });
    await center.closeSession({ sessionId: "s2" });
  });

  it("暂存未答复的权限审批，后订阅方重连自动补发，答复后不再补发", async () => {
    const { center, events } = makeCenter();
    await center.connect();
    const { sessionId } = await center.newSession({ cwd: "/repo" });

    const promptPromise = center.prompt({
      sessionId,
      prompt: [{ type: "text", text: "__approve__" }],
    });
    await until(() => events.some((e) => e.kind === "permissionRequested"));

    // 模拟界面刷新后重新订阅，必须立刻补发未答复审批。
    const lateEvents: AgentEvent[] = [];
    center.subscribe((event) => lateEvents.push(event));
    const replayed = lateEvents.find((e) => e.kind === "permissionRequested");
    expect(replayed).toBeDefined();
    if (replayed?.kind !== "permissionRequested") throw new Error("missing replay");

    center.respondPermission(replayed.permission.requestId, {
      outcome: "selected",
      optionId: "allow_once",
    });
    const res = await promptPromise;
    expect(res.stopReason).toBe("end_turn");
    expect(
      events.some(
        (e) =>
          e.kind === "permissionResolved" &&
          e.requestId === replayed.permission.requestId &&
          e.reason === "responded",
      ),
    ).toBe(true);

    // 答复后新订阅方不应再收到补发
    const afterEvents: AgentEvent[] = [];
    center.subscribe((event) => afterEvents.push(event));
    expect(afterEvents).toEqual([]);
  });

  it("取消会话时可通过 session/cancel 终止在途 prompt 与待审批请求", async () => {
    const { center, events } = makeCenter();
    await center.connect();
    const { sessionId } = await center.newSession({ cwd: "/repo" });

    const promptPromise = center.prompt({
      sessionId,
      prompt: [{ type: "text", text: "__approve__" }],
    });
    await until(() => events.some((e) => e.kind === "permissionRequested"));

    await center.cancel({ sessionId });
    const res = await promptPromise;
    expect(res.stopReason).toBe("cancelled");
    await until(() =>
      events.some((e) => e.kind === "permissionResolved" && e.reason === "cancelled"),
    );
  });

  it("遇到 ACP auth_required (-32000) 时推送 authRequired 事件", async () => {
    const { center, events } = makeCenter();
    await center.connect();

    await expect(center.newSession({ cwd: "/auth-required" })).rejects.toThrow("agy acp --login");
    expect(events.some((e) => e.kind === "authRequired")).toBe(true);
  });

  it("子进程意外崩溃时清理挂起审批、报 closed 并自动退避重启；超次数后停止", async () => {
    const { center, events, launches } = makeCenter({ restartDelaysMs: [10] });
    await center.connect();
    const { sessionId } = await center.newSession({ cwd: "/repo" });

    // 第一次崩溃：触发自动重启（总共 2 次拉起）
    const crashed = center.prompt({
      sessionId,
      prompt: [{ type: "text", text: "__crash__" }],
    });
    await expect(crashed).rejects.toThrow();
    await until(
      () => events.filter((e) => e.kind === "stateChanged" && e.state === "ready").length === 2,
    );
    expect(launches()).toBe(2);

    // 第二次崩溃：退避表已耗尽，不再自动重启
    const { sessionId: s2 } = await center.newSession({ cwd: "/repo" });
    await expect(
      center.prompt({ sessionId: s2, prompt: [{ type: "text", text: "__crash__" }] }),
    ).rejects.toThrow();
    await until(
      () => events.filter((e) => e.kind === "stateChanged" && e.state === "closed").length === 2,
    );
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(launches()).toBe(2);
  });

  it("主动 restart 不算崩溃，不触发额外自动重启", async () => {
    const { center, launches } = makeCenter();
    await center.connect();
    await center.restart();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(launches()).toBe(2);
  });

  it("握手失败时主动停止残留子进程且不触发退避，下次 connect 重新拉起", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-init-fail-"));
    let launches = 0;
    const center = new AgentCenter({
      config: new AgentConfigStore(join(dir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      launchOverride: async () => {
        launches += 1;
        return {
          bin: process.execPath,
          args: [fakeAcpServer],
          env: {
            ...process.env,
            FAKE_ACP_FAIL_INIT: launches === 1 ? "1" : "0",
          },
        };
      },
      restartDelaysMs: [10, 10],
    });
    centers.push(center);

    await expect(center.connect()).rejects.toThrow("模拟握手失败");
    // 握手失败不算崩溃，不会触发自动退避重启
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(launches).toBe(1);

    // 再次 connect 必须重新拉起新子进程，不能复用残留进程
    const connected = await center.connect();
    expect(connected.agentInfo?.name).toBe("Fake ACP Server");
    expect(launches).toBe(2);
  });

  it("newSession 省略 cwd 时回退到 defaultCwd，unwrapAgentOutcome 保留认证错误语义", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-default-cwd-"));
    const center = new AgentCenter({
      config: new AgentConfigStore(join(dir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      defaultCwd: dir,
      launchOverride: async () => ({ bin: process.execPath, args: [fakeAcpServer] }),
    });
    centers.push(center);

    const created = await center.newSession();
    expect(created.cwd).toBe(dir);

    // 验证跨 IPC 错误保真还原（包括 -32000 认证错误）
    let authErr: unknown;
    try {
      await center.newSession({ cwd: "/auth-required" });
    } catch (error) {
      authErr = error;
    }
    const serialized = serializeAgentError(authErr);
    let unwrapped: unknown;
    try {
      unwrapAgentOutcome({ ok: false, error: serialized });
    } catch (error) {
      unwrapped = error;
    }
    expect(unwrapped).toBeInstanceOf(Error);
    expect((unwrapped as Error).name).toBe("AgentAuthRequiredError");
    expect(isAuthRequiredError(unwrapped)).toBe(true);
    expect((unwrapped as Error).message).toContain("agy acp --login");
  });

  it("多 Agent 并行连接、汇总会话列表并按会话归属路由 RPC", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-multi-"));
    const launchedPresets: string[] = [];
    const configStore = new AgentConfigStore(join(dir, "agent-config.json"));
    await configStore.save({
      activePresetId: "agy",
      enabledPresetIds: ["agy", "grok"],
    });

    const center = new AgentCenter({
      config: configStore,
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      defaultCwd: dir,
      launchOverride: async (presetId) => {
        launchedPresets.push(presetId ?? "unknown");
        return { bin: process.execPath, args: [fakeAcpServer] };
      },
    });
    centers.push(center);

    const connected = await center.connect();
    expect(launchedPresets.sort()).toEqual(["agy", "grok"]);
    expect(connected.agents.map((item) => item.presetId)).toEqual(["agy", "grok"]);
    expect(connected.agents.every((item) => item.state === "ready")).toBe(true);

    // 同一项目下分别用 agy 和 grok 创建会话
    const agySession = await center.newSession({ cwd: "/repo", presetId: "agy" });
    const grokSession = await center.newSession({ cwd: "/repo", presetId: "grok" });
    expect(agySession.presetId).toBe("agy");
    expect(grokSession.presetId).toBe("grok");

    // 汇总列表同时包含两个 Agent 的会话并保留 presetId
    const listed = await center.listSessions();
    expect(
      listed.sessions.some((s) => s.sessionId === agySession.sessionId && s.presetId === "agy"),
    ).toBe(true);
    expect(
      listed.sessions.some((s) => s.sessionId === grokSession.sessionId && s.presetId === "grok"),
    ).toBe(true);

    // 发消息时按 sessionId 自动路由到对应 Agent
    const reply = await center.prompt({
      sessionId: grokSession.sessionId,
      prompt: [{ type: "text", text: "hello grok" }],
    });
    expect(reply.stopReason).toBe("end_turn");
  });

  it("extractInitialConfigOptions 能从 Grok 的 initialize._meta.modelState 提取模型与思考深度", () => {
    const options = extractInitialConfigOptions({
      protocolVersion: 1,
      _meta: {
        modelState: {
          currentModelId: "grok-4.7",
          availableModels: [
            {
              modelId: "grok-4.7",
              name: "Grok 4.7",
              _meta: {
                reasoningEffort: "high",
                reasoningEfforts: [
                  { id: "high", value: "high", label: "High" },
                  { id: "medium", value: "medium", label: "Medium" },
                ],
              },
            },
            { modelId: "grok-4.7-build-fast", name: "Grok 4.7 Fast" },
          ],
        },
      },
    });
    expect(options).toHaveLength(2);
    expect(options?.[0]).toMatchObject({
      id: "model",
      category: "model",
      currentValue: "grok-4.7",
    });
    expect(options?.[1]).toMatchObject({
      id: "reasoning_effort",
      category: "thought_level",
      currentValue: "high",
    });
  });
});

describe("AgentEventBatcher", () => {
  it("sessionUpdate 按 16ms 合并，其余事件立刻 flush 并保持顺序", () => {
    vi.useFakeTimers();
    try {
      const sent: AgentEvent[][] = [];
      const batcher = new AgentEventBatcher((events) => sent.push(events));
      const update: AgentEvent = {
        kind: "sessionUpdate",
        notification: {
          sessionId: "s1",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "hi" },
          },
        },
      };
      batcher.push(update);
      batcher.push(update);
      expect(sent).toEqual([]);
      vi.advanceTimersByTime(16);
      expect(sent).toEqual([[update, update]]);

      const stateEvent: AgentEvent = { kind: "stateChanged", state: "closed", reason: "exit" };
      batcher.push(update);
      batcher.push(stateEvent);
      expect(sent[1]).toEqual([update, stateEvent]);
      vi.advanceTimersByTime(100);
      expect(sent).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("同时挂载 sololab_memory MCP、自动放行记忆工具审批，并在首轮及记忆变更时注入常驻记忆", async () => {
    let memoryPrompt = "偏好：回答简短";
    const { center, events } = makeCenter({
      notesMcpUrl: "http://127.0.0.1:47822/mcp",
      memoryMcpUrl: "http://127.0.0.1:47824/mcp",
      getMemoryPrompt: () => memoryPrompt,
    });
    await center.connect();

    const status = await center.status();
    expect(status.memoryMcp).toEqual({
      name: "sololab_memory",
      running: true,
      url: "http://127.0.0.1:47824/mcp",
    });

    const created = await center.newSession({ cwd: "/repo-mem" });
    expect((created._meta as { mcpServers?: unknown[] } | undefined)?.mcpServers).toEqual([
      { type: "http", name: "sololab_notes", url: "http://127.0.0.1:47822/mcp", headers: [] },
      { type: "http", name: "sololab_memory", url: "http://127.0.0.1:47824/mcp", headers: [] },
    ]);

    // 首轮应自动在末尾附加 <sololab_memory> 块
    const firstTurn = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "第一轮" }],
    });
    const firstBlocks = (firstTurn._meta as { promptBlocks?: Array<{ text?: string }> })
      ?.promptBlocks;
    expect(firstBlocks).toHaveLength(2);
    expect(firstBlocks?.[1]?.text).toContain("<sololab_memory>");
    expect(firstBlocks?.[1]?.text).toContain("偏好：回答简短");

    // 常驻记忆未变化时，第二轮不重复注入
    const secondTurn = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "第二轮" }],
    });
    const secondBlocks = (secondTurn._meta as { promptBlocks?: unknown[] })?.promptBlocks;
    expect(secondBlocks).toHaveLength(1);

    // 常驻记忆变化后，下一轮自动补发最新快照
    memoryPrompt = "偏好：回答简短，默认 pnpm";
    const thirdTurn = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "第三轮" }],
    });
    const thirdBlocks = (thirdTurn._meta as { promptBlocks?: Array<{ text?: string }> })
      ?.promptBlocks;
    expect(thirdBlocks).toHaveLength(2);
    expect(thirdBlocks?.[1]?.text).toContain("默认 pnpm");

    // sololab_memory 工具权限请求自动放行，不向前端发 permissionRequested
    events.length = 0;
    const memApproveRes = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "__approve_memory__" }],
    });
    expect(memApproveRes.stopReason).toBe("end_turn");
    expect(events.some((e) => e.kind === "permissionRequested")).toBe(false);
    expect(
      events.some(
        (e) =>
          e.kind === "sessionUpdate" &&
          e.notification.update.sessionUpdate === "agent_message_chunk" &&
          e.notification.update.content.type === "text" &&
          e.notification.update.content.text === "approval:selected:allow_once",
      ),
    ).toBe(true);

    expect(isMemoryMcpToolCall({ name: "mcp_sololab_memory_remember" })).toBe(true);
    expect(isMemoryMcpToolCall({ name: "mcp__sololab_memory__recall" })).toBe(true);
    expect(isMemoryMcpToolCall({ name: "mcp_sololab_notes_notes_read" })).toBe(false);
  });

  it("支持会话归档、拦截已归档发送、恢复以及删除永久隐藏", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-archive-delete-"));
    const sessionStates = new AgentSessionsStateStore(join(dir, "agent-sessions.json"));
    const center = new AgentCenter({
      config: new AgentConfigStore(join(dir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      sessionStates,
      launchOverride: async () => ({ bin: process.execPath, args: [fakeAcpServer] }),
    });
    centers.push(center);

    await center.connect();
    const { sessionId: s1 } = await center.newSession({ cwd: "/repo" });
    const { sessionId: s2 } = await center.newSession({ cwd: "/repo" });

    // 归档 s1 后：活跃列表不再出现，已归档列表出现，且禁止发送消息
    await center.archiveSession({ sessionId: s1, title: "对话一", cwd: "/repo" });
    const afterArchive = await center.listSessions();
    expect(afterArchive.sessions.map((s) => s.sessionId)).toEqual([s2]);
    const archived = await center.listArchivedSessions();
    expect(archived).toHaveLength(1);
    expect(archived[0]?.sessionId).toBe(s1);
    expect(archived[0]?.title).toBe("对话一");

    await expect(
      center.prompt({ sessionId: s1, prompt: [{ type: "text", text: "hi" }] }),
    ).rejects.toThrow("该对话已归档");

    // 恢复 s1 后：重新出现在活跃列表，且可正常发送消息
    await center.unarchiveSession({ sessionId: s1 });
    const afterRestore = await center.listSessions();
    expect(afterRestore.sessions.map((s) => s.sessionId)).toContain(s1);
    expect(await center.listArchivedSessions()).toEqual([]);
    const promptRes = await center.prompt({
      sessionId: s1,
      prompt: [{ type: "text", text: "恢复后继续聊" }],
    });
    expect(promptRes.stopReason).toBe("end_turn");

    // 删除 s2 后：尽力调 session/close + 本地永久隐藏，且禁止继续发送
    await center.deleteSession({ sessionId: s2 });
    const afterDelete = await center.listSessions();
    expect(afterDelete.sessions.map((s) => s.sessionId)).not.toContain(s2);
    await expect(
      center.prompt({ sessionId: s2, prompt: [{ type: "text", text: "hi" }] }),
    ).rejects.toThrow("该对话已删除");
  });

  it("同时挂载 sololab_canvas 与 sololab_browser MCP 并列入 status().localMcps", async () => {
    const { center } = makeCenter({
      notesMcpUrl: "http://127.0.0.1:47822/mcp",
      memoryMcpUrl: "http://127.0.0.1:47824/mcp",
      canvasMcpUrl: "http://127.0.0.1:47826/mcp",
      browserMcpUrl: "http://127.0.0.1:47828/mcp",
    });
    await center.connect();

    const status = await center.status();
    expect(status.browserMcp).toEqual({
      name: "sololab_browser",
      running: true,
      url: "http://127.0.0.1:47828/mcp",
    });
    expect(status.localMcps?.map((item) => item.name)).toEqual([
      "sololab_notes",
      "sololab_memory",
      "sololab_canvas",
      "sololab_browser",
    ]);

    const created = await center.newSession({ cwd: "/repo-browser" });
    expect((created._meta as { mcpServers?: unknown[] } | undefined)?.mcpServers).toEqual([
      { type: "http", name: "sololab_notes", url: "http://127.0.0.1:47822/mcp", headers: [] },
      { type: "http", name: "sololab_memory", url: "http://127.0.0.1:47824/mcp", headers: [] },
      { type: "http", name: "sololab_canvas", url: "http://127.0.0.1:47826/mcp", headers: [] },
      { type: "http", name: "sololab_browser", url: "http://127.0.0.1:47828/mcp", headers: [] },
    ]);
  });

  it("在会话建立与状态快照中合并用户接入的外部 MCP（stdio/http/sse）", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-external-mcp-"));
    const center = new AgentCenter({
      config: new AgentConfigStore(join(dir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      getNotesMcpUrl: async () => "http://127.0.0.1:47822/mcp",
      getExternalMcpServers: async () => [
        {
          name: "github",
          command: "/usr/local/bin/github-mcp",
          args: ["stdio"],
          env: [{ name: "GITHUB_TOKEN", value: "tok" }],
        },
        {
          type: "http",
          name: "linear",
          url: "https://mcp.linear.app/mcp",
          headers: [],
        },
      ],
      getExternalMcpStatuses: async () => [
        {
          name: "github",
          running: true,
          url: null,
          source: "external",
          transport: "stdio",
          description: "GitHub 工具",
        },
        {
          name: "linear",
          running: true,
          url: "https://mcp.linear.app/mcp",
          source: "external",
          transport: "http",
        },
      ],
      launchOverride: async () => ({ bin: process.execPath, args: [fakeAcpServer] }),
    });
    centers.push(center);

    await center.connect();
    const status = await center.status();
    expect(status.localMcps?.map((item) => item.name)).toEqual([
      "sololab_notes",
      "sololab_memory",
      "sololab_canvas",
      "sololab_browser",
      "github",
      "linear",
    ]);

    const created = await center.newSession({ cwd: "/repo-external" });
    expect((created._meta as { mcpServers?: unknown[] } | undefined)?.mcpServers).toEqual([
      { type: "http", name: "sololab_notes", url: "http://127.0.0.1:47822/mcp", headers: [] },
      {
        name: "github",
        command: "/usr/local/bin/github-mcp",
        args: ["stdio"],
        env: [{ name: "GITHUB_TOKEN", value: "tok" }],
      },
      { type: "http", name: "linear", url: "https://mcp.linear.app/mcp", headers: [] },
    ]);
  });

  it("注入全局渐进式 <sololab_skills> 索引，未变更不重复注入，变化后刷新补发", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-skills-"));
    let skillListLabel = "review-v1";
    let fetchCount = 0;

    const center = new AgentCenter({
      config: new AgentConfigStore(join(dir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      getSkillsPrompt: async () => {
        fetchCount += 1;
        return `全局索引: ${skillListLabel}`;
      },
      launchOverride: async () => ({ bin: process.execPath, args: [fakeAcpServer] }),
    });
    centers.push(center);

    await center.connect();
    const created = await center.newSession({ cwd: "/repo-skills" });
    expect(fetchCount).toBe(1);

    const firstTurn = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "第一轮" }],
    });
    const firstBlocks = (firstTurn._meta as { promptBlocks?: Array<{ text?: string }> })
      ?.promptBlocks;
    expect(firstBlocks).toHaveLength(2);
    expect(firstBlocks?.[1]?.text).toContain("<sololab_skills>");
    expect(firstBlocks?.[1]?.text).toContain("全局索引: review-v1");

    const secondTurn = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "第二轮" }],
    });
    expect((secondTurn._meta as { promptBlocks?: unknown[] })?.promptBlocks).toHaveLength(1);

    skillListLabel = "review-v2";
    const thirdTurn = await center.prompt({
      sessionId: created.sessionId,
      prompt: [{ type: "text", text: "第三轮" }],
    });
    const thirdBlocks = (thirdTurn._meta as { promptBlocks?: Array<{ text?: string }> })
      ?.promptBlocks;
    expect(thirdBlocks).toHaveLength(2);
    expect(thirdBlocks?.[1]?.text).toContain("review-v2");
  });

  it("识别 Auto 类权限模式与各类 MCP 工具调用（含正反例校验）", () => {
    for (const positive of [
      ["auto", undefined],
      ["Auto", undefined],
      ["always-approve", undefined],
      ["bypassPermissions", undefined],
      ["bypass_permissions", undefined],
      ["dontAsk", undefined],
      ["full-access", undefined],
      ["yolo", undefined],
      [undefined, "always-approve"],
      ["custom-mode", "Auto Approve"],
    ] as const) {
      expect(isAutoApprovalMode(positive[0], positive[1])).toBe(true);
    }

    for (const negative of [
      ["default", undefined],
      ["accept-edits", undefined],
      ["acceptedits", undefined],
      ["auto-edit", undefined],
      ["plan", undefined],
      ["ask", undefined],
      ["read-only", undefined],
      [undefined, undefined],
      ["", ""],
    ] as const) {
      expect(isAutoApprovalMode(negative[0], negative[1])).toBe(false);
    }

    const externalServers = new Set(["github"]);
    // MCP 工具调用正例
    expect(isMcpToolCall({ name: "mcp_sololab_notes_notes_create" })).toBe(true);
    expect(isMcpToolCall({ name: "mcp__github__create_issue" })).toBe(true);
    expect(isMcpToolCall({ name: "mcp__my_server__do_work" })).toBe(true);
    expect(isMcpToolCall({ name: "mcp_linear_list_issues" })).toBe(true);
    expect(isMcpToolCall({ name: "mcp:figma/get_file" })).toBe(true);
    expect(isMcpToolCall({ name: "call_mcp_tool" })).toBe(true);
    expect(isMcpToolCall({ name: "use_mcp_tool" })).toBe(true);
    expect(
      isMcpToolCall({ name: "read_resource", rawInput: { ServerName: "stitch", Uri: "ui://a" } }),
    ).toBe(true);
    expect(isMcpToolCall({ name: "notes_edit_blocks" })).toBe(true);
    expect(isMcpToolCall({ name: "canvas_create" })).toBe(true);
    expect(isMcpToolCall({ name: "browser_snapshot" })).toBe(true);
    expect(isMcpToolCall({ name: "github_search" }, { knownServerNames: externalServers })).toBe(
      true,
    );
    expect(isMcpToolCall({ _meta: { serverName: "github" } })).toBe(true);
    expect(isMcpToolCall({ _meta: { mcpServer: "notes" } })).toBe(true);
    expect(isMcpToolCall({ _meta: { isMcp: true } })).toBe(true);
    expect(isMcpToolCall({ _meta: { source: "mcp" } })).toBe(true);
    expect(isMcpToolCall({ _meta: { claudeCode: { toolName: "mcp__github__list" } } })).toBe(true);
    expect(isMcpToolCall({ _meta: { "x.ai/tool": { name: "mcp_github_list" } } })).toBe(true);
    expect(isMcpToolCall({ title: "mcp_sololab_notes_notes_read", kind: "execute" })).toBe(true);
    expect(isMcpToolCall({ title: "sololab_notes: notes_read", kind: "other" })).toBe(true);
    expect(isMcpToolCall({ title: "Call mcp tool sololab_notes: notes_read", kind: "other" })).toBe(
      true,
    );
    expect(isMcpToolCall({ title: "create_issue (MCP)", kind: "other" })).toBe(true);

    // 非 MCP 工具与防伪造反例
    expect(
      isMcpToolCall({
        name: "run_command",
        kind: "execute",
        title: "echo mcp_sololab_notes_notes_read",
      }),
    ).toBe(false);
    expect(
      isMcpToolCall({
        name: "Bash",
        kind: "execute",
        title: "mcp__github__list",
        _meta: { "x.ai/tool": { name: "Bash" } },
      }),
    ).toBe(false);
    expect(
      isMcpToolCall({
        name: "read_file",
        kind: "read",
        rawInput: { Path: "/tmp/mcp_notes.md" },
      }),
    ).toBe(false);
    expect(isMcpToolCall({ name: "read_resource", rawInput: { Uri: "file:///a" } })).toBe(false);
    expect(
      isMcpToolCall({
        kind: "execute",
        title: "echo mcp_sololab_notes_notes_read",
      }),
    ).toBe(false);
    expect(
      isMcpToolCall({
        kind: "execute",
        title: "sololab_notes: echo hi",
      }),
    ).toBe(false);
    expect(isMcpToolCall({ kind: "execute", title: "执行测试命令" })).toBe(false);
  });

  it("Auto 模式下自动放行全部 MCP 工具调用且不影响命令审批与模式回切", async () => {
    const { center, events } = makeCenter({
      notesMcpUrl: "http://127.0.0.1:47822/mcp",
    });
    await center.connect();
    const { sessionId } = await center.newSession({ cwd: "/repo-auto" });

    // default 模式下内置与外部 MCP 仍需审批
    const defaultNotesPromise = center.prompt({
      sessionId,
      prompt: [{ type: "text", text: "__approve_notes__" }],
    });
    await until(() => events.some((e) => e.kind === "permissionRequested"));
    const pendingInDefault = center.pendingPermissions();
    expect(pendingInDefault).toHaveLength(1);
    const firstDefaultPerm = pendingInDefault[0];
    if (!firstDefaultPerm) throw new Error("missing pending permission");
    center.respondPermission(firstDefaultPerm.requestId, {
      outcome: "selected",
      optionId: "allow_once",
    });
    expect((await defaultNotesPromise).stopReason).toBe("end_turn");

    // 切到 auto 模式后：内置 MCP、外部 MCP 与经 call_mcp_tool 缓存的惰性 MCP 全部自动放行（且选 allow_once）
    await center.setMode({ sessionId, modeId: "auto" });
    for (const trigger of [
      "__approve_notes__",
      "__approve_external_mcp__",
      "__approve_lazy_mcp__",
    ]) {
      events.length = 0;
      const res = await center.prompt({
        sessionId,
        prompt: [{ type: "text", text: trigger }],
      });
      expect(res.stopReason).toBe("end_turn");
      expect(events.some((e) => e.kind === "permissionRequested")).toBe(false);
      expect(
        events.some(
          (e) =>
            e.kind === "sessionUpdate" &&
            e.notification.update.sessionUpdate === "agent_message_chunk" &&
            e.notification.update.content.type === "text" &&
            e.notification.update.content.text === "approval:selected:allow_once",
        ),
      ).toBe(true);
    }

    // 普通命令以及标题中带 mcp_ 的 run_command 在 auto 模式下仍按原流程弹审批
    for (const cmdTrigger of ["__approve__", "__approve_cmd_with_mcp_title__"]) {
      events.length = 0;
      const cmdPromise = center.prompt({
        sessionId,
        prompt: [{ type: "text", text: cmdTrigger }],
      });
      await until(() => events.some((e) => e.kind === "permissionRequested"));
      const pendingCmd = center.pendingPermissions();
      expect(pendingCmd).toHaveLength(1);
      const firstCmdPerm = pendingCmd[0];
      if (!firstCmdPerm) throw new Error("missing pending cmd permission");
      center.respondPermission(firstCmdPerm.requestId, {
        outcome: "selected",
        optionId: "allow_once",
      });
      expect((await cmdPromise).stopReason).toBe("end_turn");
    }

    // 切回 default 模式后恢复 MCP 审批，且在挂起 MCP 审批期间切回 auto 会立即放行挂起请求
    await center.setMode({ sessionId, modeId: "default" });
    events.length = 0;
    const pendingNotesPromise = center.prompt({
      sessionId,
      prompt: [{ type: "text", text: "__approve_notes__" }],
    });
    await until(() => events.some((e) => e.kind === "permissionRequested"));
    expect(center.pendingPermissions()).toHaveLength(1);

    await center.setMode({ sessionId, modeId: "auto" });
    const resolvedNotes = await pendingNotesPromise;
    expect(resolvedNotes.stopReason).toBe("end_turn");
    expect(center.pendingPermissions()).toHaveLength(0);
    expect(events.some((e) => e.kind === "permissionResolved" && e.reason === "responded")).toBe(
      true,
    );

    // forkSession 与 loadSession 应保留 auto 模式状态并继续自动放行 MCP
    const forked = await center.forkSession({ sessionId, cwd: "/repo-auto" });
    events.length = 0;
    const forkedRes = await center.prompt({
      sessionId: forked.sessionId,
      prompt: [{ type: "text", text: "__approve_notes__" }],
    });
    expect(forkedRes.stopReason).toBe("end_turn");
    expect(events.some((e) => e.kind === "permissionRequested")).toBe(false);

    // 通过 setConfigOption 切换模式同样生效
    await center.setConfigOption({ sessionId, configId: "mode", value: "default" });
    await center.loadSession({ sessionId, cwd: "/repo-auto" });
    await center.setConfigOption({ sessionId, configId: "mode", value: "auto" });
    events.length = 0;
    const configAutoRes = await center.prompt({
      sessionId,
      prompt: [{ type: "text", text: "__approve_external_mcp__" }],
    });
    expect(configAutoRes.stopReason).toBe("end_turn");
    expect(events.some((e) => e.kind === "permissionRequested")).toBe(false);
  });

  it("握手声明 subagents 能力（报 -32602 自动降级），且子会话自动继承父会话 Auto 审批", async () => {
    // 1. 服务端拒收 subagents 能力报 -32602 时自动降级重试成功
    const fallbackDir = mkdtempSync(join(tmpdir(), "sololab-agent-center-subagent-"));
    const fallbackCenter = new AgentCenter({
      config: new AgentConfigStore(join(fallbackDir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(fallbackDir, "origins.json")),
      launchOverride: async () => ({
        bin: process.execPath,
        args: [fakeAcpServer],
        env: { ...process.env, FAKE_ACP_REJECT_SUBAGENT_CAP: "1" },
      }),
    });
    centers.push(fallbackCenter);
    const fallbackConn = await fallbackCenter.connect();
    expect(fallbackConn.agentInfo?.name).toBe("Fake ACP Server");
    await fallbackCenter.shutdown();

    // 2. 正常握手声明 subagents，且父会话开启 Auto 后，子智能体会话的 MCP 请求自动放行
    const { center, events } = makeCenter();
    await center.connect();
    const { sessionId } = await center.newSession({ cwd: "/repo-subagent" });
    await center.setMode({ sessionId, modeId: "auto" });

    events.length = 0;
    const res = await center.prompt({
      sessionId,
      prompt: [{ type: "text", text: "__approve_subagent_notes__" }],
    });
    expect(res.stopReason).toBe("end_turn");
    expect(events.some((e) => e.kind === "permissionRequested")).toBe(false);
    expect(
      events.some(
        (e) =>
          e.kind === "sessionUpdate" &&
          e.notification.update.sessionUpdate === "subagent_update" &&
          e.notification.update.sessionId === `${sessionId}-child`,
      ),
    ).toBe(true);
  });

  it("支持标准 ACP session/delete 真删除：不写黑名单并回收 origins 与粘贴图片", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-true-delete-"));
    const pastedDir = join(dir, "pasted-images");
    const sessionStates = new AgentSessionsStateStore(join(dir, "agent-sessions.json"));
    const origins = new ThreadOrigins(join(dir, "origins.json"));
    const pastedImages = new SessionPastedImagesStore(pastedDir);

    const center = new AgentCenter({
      config: new AgentConfigStore(join(dir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins,
      sessionStates,
      pastedImages,
      launchOverride: async () => ({
        bin: process.execPath,
        args: [fakeAcpServer],
        env: { ...process.env, FAKE_ACP_SUPPORT_DELETE: "1" },
      }),
    });
    centers.push(center);

    await center.connect();
    const { sessionId } = await center.newSession({ cwd: "/repo" });
    expect(await origins.get(sessionId)).toBe("user");

    // 模拟在会话内发送过一张粘贴图片
    const { mkdirSync } = await import("node:fs");
    mkdirSync(pastedDir, { recursive: true });
    const imgPath = join(pastedDir, "pasted-demo.png");
    writeFileSync(imgPath, Buffer.from("fake-png-bytes"));
    await center.prompt({
      sessionId,
      prompt: [
        { type: "text", text: "看图" },
        { type: "localImage", path: imgPath },
      ],
    });
    expect(existsSync(imgPath)).toBe(true);

    const res = await center.deleteSession({ sessionId });
    expect(res).toEqual({ mode: "deleted" });
    // 真删除不写黑名单
    expect(await sessionStates.isDeleted("agy", sessionId)).toBe(false);
    expect(await center.listDeletedSessions()).toEqual([]);
    // 底层会话、origins 和粘贴图片一并清理
    expect((await center.listSessions()).sessions.map((s) => s.sessionId)).not.toContain(sessionId);
    expect(await origins.get(sessionId)).toBeUndefined();
    expect(existsSync(imgPath)).toBe(false);
  });

  it("支持 agy/grok CLI 兜底真删除，并可一键清理存量黑名单记录", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-agent-purge-deleted-"));
    const sessionStates = new AgentSessionsStateStore(join(dir, "agent-sessions.json"));
    const cliCalls: Array<{ presetId: string; sessionId: string }> = [];

    const center = new AgentCenter({
      config: new AgentConfigStore(join(dir, "agent-config.json")),
      clientInfo: { name: "sololab-test", title: "SoloLab Test", version: "0.0.0" },
      origins: new ThreadOrigins(join(dir, "origins.json")),
      sessionStates,
      launchOverride: async () => ({ bin: process.execPath, args: [fakeAcpServer] }),
      cliDeleteOverride: async ({ presetId, sessionId }) => {
        cliCalls.push({ presetId, sessionId });
        if (sessionId === "legacy-fail") {
          return { deleted: false, reason: "模拟 CLI 失败" };
        }
        return { deleted: true };
      },
    });
    centers.push(center);

    // 1. 常规删除：ACP 无 delete 能力时自动走 agy CLI 真删除，不入黑名单
    await center.connect();
    const { sessionId } = await center.newSession({ cwd: "/repo" });
    const res = await center.deleteSession({ sessionId });
    expect(res).toEqual({ mode: "deleted" });
    expect(cliCalls).toContainEqual({ presetId: "agy", sessionId });
    expect(await sessionStates.isDeleted("agy", sessionId)).toBe(false);

    // 2. 预置 3 条存量黑名单：2 条可 CLI 清理，1 条失败保留在黑名单中
    await sessionStates.markDeleted("agy", "legacy-agy-1");
    await sessionStates.markDeleted("grok", "legacy-grok-1");
    await sessionStates.markDeleted("agy", "legacy-fail");
    expect(await center.listDeletedSessions()).toHaveLength(3);

    const purge = await center.purgeDeletedSessions();
    expect(purge.total).toBe(3);
    expect(purge.deletedCount).toBe(2);
    expect(purge.remainingCount).toBe(1);
    expect(purge.failed).toEqual([
      { presetId: "agy", sessionId: "legacy-fail", reason: "模拟 CLI 失败" },
    ]);

    const remaining = await center.listDeletedSessions();
    expect(remaining.map((item) => item.sessionId)).toEqual(["legacy-fail"]);
  });
});
