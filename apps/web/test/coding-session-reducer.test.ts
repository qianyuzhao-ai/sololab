import { stripInjectedSkillsText, wrapSkillInvokeBlock } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  applySessionMetadata,
  applySessionUpdate,
  createSessionState,
  extractAgentTier,
  extractSessionSentImages,
  finishLocalTurn,
  finishSessionReplay,
  looksCompactedUsage,
  preserveReplayTimings,
  resetSessionTimeline,
  restoreSessionSentImages,
  startLocalTurn,
} from "../src/lib/coding/session-reducer.ts";

describe("ACP session-reducer", () => {
  it("从 _meta.antigravity.tier 解析订阅档位", () => {
    expect(
      extractAgentTier({
        antigravity: { tier: { name: "Google AI Ultra", id: "g1-ultra-lite-tier" } },
      }),
    ).toEqual({ name: "Google AI Ultra", id: "g1-ultra-lite-tier" });
    expect(extractAgentTier(null)).toBeNull();
    expect(extractAgentTier({})).toBeNull();
  });

  it("流式合并思考、工具调用、正文并在 finishLocalTurn 后收尾", () => {
    let state = createSessionState();
    state = startLocalTurn(state, {
      id: "turn-1",
      blocks: [{ type: "text", text: "检查一下代码" }],
      startedAtMs: 1000,
    });
    // 服务端如果回显 user_message_chunk，不重复添加用户消息。
    state = applySessionUpdate(
      state,
      { sessionUpdate: "user_message_chunk", content: { type: "text", text: "检查一下代码" } },
      1050,
    );
    expect(state.turns).toHaveLength(1);
    expect(state.turns[0]?.items).toHaveLength(1);

    // 连续思考分片合并。
    state = applySessionUpdate(
      state,
      { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "先看 " } },
      1100,
    );
    state = applySessionUpdate(
      state,
      { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "package.json" } },
      1150,
    );

    // 工具调用创建与更新。
    state = applySessionUpdate(
      state,
      {
        sessionUpdate: "tool_call",
        toolCallId: "tc-1",
        title: "读取 package.json",
        kind: "read",
        status: "in_progress",
      },
      1200,
    );
    state = applySessionUpdate(
      state,
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "tc-1",
        status: "completed",
        locations: [{ path: "/repo/package.json", line: 1 }],
        content: [{ type: "content", content: { type: "text", text: '{"name":"demo"}' } }],
      },
      1300,
    );

    // 连续正文分片合并。
    state = applySessionUpdate(
      state,
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "已经" } },
      1400,
    );
    state = applySessionUpdate(
      state,
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "检查完毕。" } },
      1500,
    );

    state = finishLocalTurn(state, "turn-1", {
      ok: true,
      response: {
        stopReason: "end_turn",
        usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150 },
      },
      completedAtMs: 2000,
    });

    const turn = state.turns[0];
    expect(turn?.status).toBe("completed");
    expect(turn?.usage?.totalTokens).toBe(150);
    expect(turn?.items.map((item) => item.type)).toEqual([
      "userMessage",
      "thought",
      "toolCall",
      "agentMessage",
    ]);
    expect(turn?.items[1]?.type === "thought" && turn.items[1].text).toBe("先看 package.json");
    expect(turn?.items[2]?.type === "toolCall" && turn.items[2].status).toBe("completed");
    expect(turn?.items[3]?.type === "agentMessage" && turn.items[3].text).toBe("已经检查完毕。");
  });

  it("支持 session/load 重放多轮历史并正确拆轮与收尾", () => {
    let state = createSessionState();
    state = applySessionUpdate(state, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "第一问" },
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "第一答" },
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "第二问" },
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "第二答" },
    });
    state = finishSessionReplay(state);

    expect(state.turns).toHaveLength(2);
    expect(state.turns.every((turn) => turn.status === "completed")).toBe(true);
    expect(state.turns[0]?.items[0]?.type).toBe("userMessage");
    expect(state.turns[1]?.items[1]?.type === "agentMessage" && state.turns[1].items[1].text).toBe(
      "第二答",
    );

    const reset = resetSessionTimeline(state);
    expect(reset.turns).toEqual([]);
  });

  it("处理 plan、available_commands、config_option、current_mode、session_info、usage_update", () => {
    let state = applySessionMetadata(createSessionState(), {
      configOptions: [
        {
          id: "mode",
          name: "Mode",
          category: "mode",
          type: "select",
          currentValue: "default",
          options: [
            { value: "default", name: "Default" },
            { value: "auto", name: "Auto" },
          ],
        },
      ],
      modes: {
        currentModeId: "default",
        availableModes: [
          { id: "default", name: "Default" },
          { id: "auto", name: "Auto" },
        ],
      },
    });

    state = applySessionUpdate(state, {
      sessionUpdate: "available_commands_update",
      availableCommands: [{ name: "plan", description: "制定计划" }],
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "current_mode_update",
      currentModeId: "auto",
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "session_info_update",
      title: "ACP 迁移讨论",
      updatedAt: "2026-12-04T06:00:00Z",
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "usage_update",
      used: 12000,
      size: 200000,
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "plan",
      entries: [{ content: "实现前端", priority: "high", status: "in_progress" }],
    });

    expect(state.availableCommands).toHaveLength(1);
    expect(state.modes?.currentModeId).toBe("auto");
    expect(state.configOptions[0]?.type === "select" && state.configOptions[0].currentValue).toBe(
      "auto",
    );
    expect(state.title).toBe("ACP 迁移讨论");
    expect(state.usage?.used).toBe(12000);
    expect(state.usageHistory).toHaveLength(1);
    expect(state.turns[0]?.items[0]?.type).toBe("plan");
  });

  it("cancelled stopReason 标记为 cancelled，并正确检测上下文压缩回落", () => {
    let state = startLocalTurn(createSessionState(), {
      id: "t-cancel",
      blocks: [{ type: "text", text: "跑个长任务" }],
    });
    state = finishLocalTurn(state, "t-cancel", {
      ok: true,
      response: { stopReason: "cancelled" },
    });
    expect(state.turns[0]?.status).toBe("cancelled");
    expect(looksCompactedUsage(100_000, 60_000)).toBe(true);
    expect(looksCompactedUsage(100_000, 95_000)).toBe(false);
  });

  it("历史重放与延迟到达的 session/update 不会把已完成会话误标为 inProgress", () => {
    let state = createSessionState();
    state = applySessionUpdate(state, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "历史提问" },
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "历史回答" },
    });
    // 即使还没调用 finishSessionReplay，重放轮次也不应处于 inProgress。
    expect(state.turns.some((turn) => turn.status === "inProgress")).toBe(false);

    state = finishSessionReplay(state);
    // 重放完成后若有延迟的 plan/chunk 到达，也不应重新进入回复中状态。
    state = applySessionUpdate(state, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "补充" },
    });
    expect(state.turns.some((turn) => turn.status === "inProgress")).toBe(false);
  });

  it("历史重放时自动剥离 <sololab_memory> 注入块并格式化记忆工具中文标题", () => {
    let state = createSessionState();
    // 单条消息跨分片重放：先用户正文，后半段分片里带了 <sololab_memory>
    state = applySessionUpdate(state, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "帮我改一下路由\n<sololab_memory>\n偏好：用中文" },
    });
    state = applySessionUpdate(state, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "\n</sololab_memory>" },
    });
    const firstTurn = state.turns[0];
    expect(firstTurn?.items[0]).toMatchObject({
      type: "userMessage",
      blocks: [{ type: "text", text: "帮我改一下路由" }],
    });

    // 工具调用使用中文名称
    state = applySessionUpdate(state, {
      sessionUpdate: "tool_call",
      toolCallId: "tc-mem-1",
      name: "mcp_sololab_memory_remember",
      title: "mcp_sololab_memory_remember",
      status: "completed",
    });
    expect(firstTurn?.items.length).toBe(1);
    expect(state.turns[0]?.items[1]).toMatchObject({
      type: "toolCall",
      title: "保存记忆",
    });

    // 纯记忆注入块重放时不应产生空白用户消息
    state = applySessionUpdate(state, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "好的" },
    });
    const countBefore = state.turns.length;
    state = applySessionUpdate(state, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "<sololab_memory>\n偏好：用中文\n</sololab_memory>" },
    });
    expect(state.turns).toHaveLength(countBefore);
  });

  it("剥离乐观发送与历史重放中的 <sololab_skills> 和 <sololab_skill_invoke> 隐式块", () => {
    const invokeBlock = wrapSkillInvokeBlock(
      {
        name: "release-check",
        skillFilePath: "/repo/.agents/skills/release-check/SKILL.md",
        dirPath: "/repo/.agents/skills/release-check",
      },
      "跑全量检查",
    );

    // 乐观发送后的显示文本经 stripInjectedSkillsText 清理后仅保留用户可见指令。
    const optimistic = startLocalTurn(createSessionState(), {
      id: "turn-skill",
      blocks: [
        { type: "text", text: "使用 Skill「release-check」：跑全量检查" },
        { type: "text", text: invokeBlock },
      ],
    });
    const optimisticRaw = optimistic.turns[0]?.items[0];
    expect(optimisticRaw?.type).toBe("userMessage");
    if (optimisticRaw?.type === "userMessage") {
      const joined = optimisticRaw.blocks
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      expect(stripInjectedSkillsText(joined)).toBe("使用 Skill「release-check」：跑全量检查");
    }

    // 历史分片重放时跨分片剥离 <sololab_skills> 与 <sololab_skill_invoke>
    let replay = createSessionState();
    replay = applySessionUpdate(replay, {
      sessionUpdate: "user_message_chunk",
      content: {
        type: "text",
        text: "使用 Skill「release-check」\n<sololab_skills>\n- [项目] release-check",
      },
    });
    replay = applySessionUpdate(replay, {
      sessionUpdate: "user_message_chunk",
      content: {
        type: "text",
        text: `\n</sololab_skills>\n${invokeBlock}`,
      },
    });
    expect(replay.turns[0]?.items[0]).toMatchObject({
      type: "userMessage",
      blocks: [{ type: "text", text: "使用 Skill「release-check」" }],
    });

    // 纯 Skill 索引块重放不产生空白消息
    replay = applySessionUpdate(replay, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "收到" },
    });
    const beforePureSkillBlock = replay.turns.length;
    replay = applySessionUpdate(replay, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "<sololab_skills>\n- demo\n</sololab_skills>" },
    });
    expect(replay.turns).toHaveLength(beforePureSkillBlock);
  });

  it("preserveReplayTimings 在 session/load 重放后保留本地记录的轮次耗时，并支持从工具输出提取历史时间戳", () => {
    let live = createSessionState();
    live = startLocalTurn(live, {
      id: "turn-live",
      blocks: [{ type: "text", text: "优化回复样式" }],
      startedAtMs: 10_000,
    });
    live = applySessionUpdate(
      live,
      {
        sessionUpdate: "tool_call",
        toolCallId: "tc-1",
        title: "读取 styles.css",
        status: "completed",
      },
      12_000,
    );
    live = applySessionUpdate(
      live,
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "已完成" } },
      13_000,
    );
    live = finishLocalTurn(live, "turn-live", {
      ok: true,
      response: { stopReason: "end_turn" },
      completedAtMs: 15_500,
    });
    // 后台任务异步唤醒继续追加内容时，自动顺延轮次完成时间
    live = applySessionUpdate(
      live,
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "并已通过构建。" } },
      18_000,
    );
    expect(live.turns[0]?.completedAtMs).toBe(18_000);

    // 模拟重开应用触发 session/load 重放（无时间戳流），合并回本地快照耗时
    let replayed = resetSessionTimeline(live);
    replayed = applySessionUpdate(replayed, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "优化回复样式" },
    });
    replayed = applySessionUpdate(replayed, {
      sessionUpdate: "tool_call",
      toolCallId: "tc-1",
      title: "读取 styles.css",
      status: "completed",
    });
    replayed = applySessionUpdate(replayed, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "已完成并已通过构建。" },
    });
    replayed = preserveReplayTimings(finishSessionReplay(replayed), live);

    expect(replayed.turns[0]?.startedAtMs).toBe(10_000);
    expect(replayed.turns[0]?.completedAtMs).toBe(18_000);

    // 无本地快照时，从工具输出中的 Created At / Completed At 推导耗时
    let coldReplay = createSessionState();
    coldReplay = applySessionUpdate(coldReplay, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "检查仓库" },
    });
    coldReplay = applySessionUpdate(coldReplay, {
      sessionUpdate: "tool_call",
      toolCallId: "tc-cold",
      title: "git status",
      status: "completed",
      content: [
        {
          type: "content",
          content: {
            type: "text",
            text: "Created At: 2026-12-05T20:27:00+08:00\nCompleted At: 2026-12-05T20:27:06+08:00\nok",
          },
        },
      ],
    });
    coldReplay = finishSessionReplay(coldReplay);
    expect(
      (coldReplay.turns[0]?.completedAtMs ?? 0) - (coldReplay.turns[0]?.startedAtMs ?? 0),
    ).toBe(6_000);
  });

  it("preserveReplayTimings 与 restoreSessionSentImages 在重放缺失图片块时还原图片且不重复追加", () => {
    let live = createSessionState();
    live = startLocalTurn(live, {
      id: "turn-img-1",
      blocks: [
        { type: "text", text: "看看这张截图里的问题" },
        { type: "localImage", path: "/Users/hugo/pasted-images/shot-1.png" },
      ],
      startedAtMs: 20_000,
    });
    live = finishLocalTurn(live, "turn-img-1", {
      ok: true,
      response: { stopReason: "end_turn" },
      completedAtMs: 22_000,
    });

    const savedImages = extractSessionSentImages(live);
    expect(savedImages).toEqual([
      {
        turnIndex: 0,
        signature: "看看这张截图里的问题",
        paths: ["/Users/hugo/pasted-images/shot-1.png"],
      },
    ]);

    // 1) 模拟重放只返回文本、未返回图片块：preserveReplayTimings 自动从本地状态合并图片
    let replayed = resetSessionTimeline(live);
    replayed = applySessionUpdate(replayed, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "看看这张截图里的问题" },
    });
    const mergedFromSnapshot = preserveReplayTimings(finishSessionReplay(replayed), live);
    const mergedUser = mergedFromSnapshot.turns[0]?.items[0];
    expect(mergedUser?.type).toBe("userMessage");
    if (mergedUser?.type === "userMessage") {
      expect(mergedUser.blocks).toContainEqual({
        type: "localImage",
        path: "/Users/hugo/pasted-images/shot-1.png",
      });
    }

    // 2) 无本地全量快照时，通过独立持久化的 savedImages 还原图片
    const restoredCold = restoreSessionSentImages(finishSessionReplay(replayed), savedImages);
    const coldUser = restoredCold.turns[0]?.items[0];
    expect(coldUser?.type).toBe("userMessage");
    if (coldUser?.type === "userMessage") {
      expect(coldUser.blocks).toContainEqual({
        type: "localImage",
        path: "/Users/hugo/pasted-images/shot-1.png",
      });
    }

    // 3) 服务端重放已经包含 image 块（如 Pi）时，不重复追加
    let replayWithServerImage = createSessionState();
    replayWithServerImage = applySessionUpdate(replayWithServerImage, {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: "看看这张截图里的问题" },
    });
    replayWithServerImage = applySessionUpdate(replayWithServerImage, {
      sessionUpdate: "user_message_chunk",
      content: { type: "image", mimeType: "image/png", data: "aGVsbG8=" },
    });
    const deduped = restoreSessionSentImages(
      finishSessionReplay(replayWithServerImage),
      savedImages,
    );
    const dedupedUser = deduped.turns[0]?.items[0];
    expect(dedupedUser?.type).toBe("userMessage");
    if (dedupedUser?.type === "userMessage") {
      const imageBlocks = dedupedUser.blocks.filter(
        (b) => b.type === "image" || b.type === "localImage",
      );
      expect(imageBlocks).toHaveLength(1);
    }
  });

  it("正确合并 ACP 原生 subagent_update 增量补丁并在 resetSessionTimeline 时清空", () => {
    let state = createSessionState({ hydrated: true });
    state = applySessionUpdate(
      state,
      {
        sessionUpdate: "subagent_update",
        sessionId: "child-1",
        title: "Codebase Surveyor",
        description: "盘点文案",
        capabilities: { cancel: {} },
        state: { state: "running" },
      },
      2_000,
    );
    expect(state.subagents?.["child-1"]).toEqual({
      sessionId: "child-1",
      title: "Codebase Surveyor",
      description: "盘点文案",
      canCancel: true,
      state: "running",
      stopReason: undefined,
      errorMessage: undefined,
      updatedAtMs: 2_000,
    });

    // 省略字段保留原值，传入 idle + error 时更新终止原因并清空 capabilities
    state = applySessionUpdate(
      state,
      {
        sessionUpdate: "subagent_update",
        sessionId: "child-1",
        capabilities: null,
        state: {
          state: "idle",
          stopReason: "error",
          error: { code: -32000, message: "子智能体超时" },
        },
      },
      3_000,
    );
    expect(state.subagents?.["child-1"]).toMatchObject({
      title: "Codebase Surveyor",
      canCancel: false,
      state: "idle",
      stopReason: "error",
      errorMessage: "子智能体超时",
      updatedAtMs: 3_000,
    });

    const reset = resetSessionTimeline(state);
    expect(reset.subagents).toEqual({});
  });
});
