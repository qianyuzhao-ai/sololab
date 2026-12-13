import { describe, expect, it } from "vitest";
import {
  applyRemoteSessionEvent,
  buildPairingUri,
  createRemoteSessionSnapshot,
  normalizeRemoteBaseUrl,
  parsePairingInput,
  remoteDevicePushRegistrationSchema,
  remoteSessionLiveActivityTokenSchema,
  stripInjectedSystemTags,
} from "../src/index.ts";

describe("remote-protocol 配对链接与地址校验", () => {
  it("支持编码和解析标准 sololab://pair 链接", () => {
    const payload = {
      v: 1 as const,
      baseUrl: "https://demo-tunnel.trycloudflare.com/",
      secret: "a1b2c3d4e5f6g7h8i9j0k1l2",
      expiresAt: "2026-12-14T05:00:00.000Z",
    };
    const uri = buildPairingUri(payload);
    expect(uri.startsWith("sololab://pair?")).toBe(true);

    const parsed = parsePairingInput(uri);
    expect(parsed).toEqual({
      ...payload,
      baseUrl: "https://demo-tunnel.trycloudflare.com",
    });
  });

  it("允许本机模拟器使用 http://127.0.0.1，拒绝非回环明文 http", () => {
    expect(normalizeRemoteBaseUrl("http://127.0.0.1:17890/")).toBe("http://127.0.0.1:17890");
    expect(() => normalizeRemoteBaseUrl("http://192.168.1.5:17890")).toThrow(/https:\/\//);
  });

  it("严格校验 APNs 与灵动岛十六进制设备令牌格式", () => {
    const validHex = "a1b2c3d4".repeat(8);
    expect(
      remoteDevicePushRegistrationSchema.safeParse({
        apnsEnvironment: "sandbox",
        apnsDeviceToken: validHex,
        liveActivityPushToStartToken: validHex,
      }).success,
    ).toBe(true);
    expect(
      remoteDevicePushRegistrationSchema.safeParse({
        apnsDeviceToken: "not-a-hex-token-with-spaces!!",
      }).success,
    ).toBe(false);
    expect(
      remoteSessionLiveActivityTokenSchema.safeParse({
        activityPushToken: null,
      }).success,
    ).toBe(true);
  });
});

describe("remote-protocol 会话状态归约", () => {
  it("剥离自动注入的记忆与 Skill 系统标签块", () => {
    const raw =
      "帮我检查一下登录逻辑\n<sololab_memory>\n用户偏好中文提交\n</sololab_memory>\n<sololab_skills>\n- demo\n</sololab_skills>";
    expect(stripInjectedSystemTags(raw)).toBe("帮我检查一下登录逻辑");
  });

  it("归约完整的一轮实时提问、思考、工具调用、执行计划与收尾", () => {
    let state = createRemoteSessionSnapshot({
      sessionId: "sess-1",
      presetId: "agy",
      cwd: "/Users/demo/repo",
    });

    state = applyRemoteSessionEvent(state, {
      kind: "promptStarted",
      turnId: "turn-abc",
      text: "跑一下测试\n<sololab_memory>hidden</sololab_memory>",
      startedAtMs: 1000,
    });
    expect(state.isRunning).toBe(true);
    expect(state.turns).toHaveLength(1);
    expect(state.turns[0]?.items[0]).toMatchObject({
      type: "userMessage",
      text: "跑一下测试",
    });

    // 服务端立即回显 user_message_chunk 时不重复插入用户消息
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: "跑一下测试" },
      },
    });
    expect(state.turns).toHaveLength(1);

    // 流式思考与正文合并
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: "先看下 package.json" },
      },
    });
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "tc-1",
        title: "run_command",
        name: "run_command",
        status: "in_progress",
        rawInput: { CommandLine: "pnpm test" },
      },
    });
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId: "tc-1",
        status: "completed",
        rawOutput: "All tests passed",
      },
    });
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "plan",
        entries: [{ content: "执行单元测试", priority: "medium", status: "completed" }],
      },
    });
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "测试全部通过" },
      },
    });
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "！" },
      },
    });
    state = applyRemoteSessionEvent(state, {
      kind: "promptFinished",
      turnId: "turn-abc",
      ok: true,
      stopReason: "end_turn",
      completedAtMs: 2500,
    });

    expect(state.isRunning).toBe(false);
    expect(state.latestPlan).toHaveLength(1);
    const turn = state.turns[0];
    expect(turn?.status).toBe("completed");
    const toolItem = turn?.items.find((i) => i.type === "toolCall");
    expect(toolItem).toMatchObject({
      type: "toolCall",
      title: "执行命令",
      summary: "pnpm test",
      outputPreview: "All tests passed",
      status: "completed",
    });
    const msgItem = turn?.items.find((i) => i.type === "agentMessage");
    expect(msgItem).toMatchObject({
      type: "agentMessage",
      text: "测试全部通过！",
    });
  });

  it("历史重放时自动合并跨分片的系统标签并在 replayFinished 收尾", () => {
    let state = createRemoteSessionSnapshot({ sessionId: "sess-2" });
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: "重构路由\n<sololab_memory>前半段" },
      },
    });
    state = applyRemoteSessionEvent(state, {
      kind: "update",
      update: {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: "后半段</sololab_memory>" },
      },
    });
    state = applyRemoteSessionEvent(state, { kind: "replayFinished" });

    expect(state.hydrated).toBe(true);
    expect(state.isRunning).toBe(false);
    expect(state.turns[0]?.items[0]).toMatchObject({
      type: "userMessage",
      text: "重构路由",
    });
  });
});
