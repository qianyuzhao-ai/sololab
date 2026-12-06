import type { PendingPermission } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  buildPermissionNotification,
  buildTurnNotification,
  isCancelledPromptError,
  isSessionVisibleInUi,
  summarizeMarkdownForNotification,
} from "../src/lib/coding/notifications.ts";
import type { AgentTurn } from "../src/lib/coding/session-reducer.ts";

describe("coding notifications", () => {
  it("仅在 Coding 首页、无右侧全屏遮挡且停留在目标会话时判定为当前可见", () => {
    expect(
      isSessionVisibleInUi("s1", { pathname: "/", activeSessionId: "s1", rightExpanded: false }),
    ).toBe(true);
    expect(
      isSessionVisibleInUi("s1", { pathname: "/", activeSessionId: "s2", rightExpanded: false }),
    ).toBe(false);
    expect(
      isSessionVisibleInUi("s1", {
        pathname: "/",
        activeSessionId: undefined,
        rightExpanded: false,
      }),
    ).toBe(false);
    expect(
      isSessionVisibleInUi("s1", {
        pathname: "/notes",
        activeSessionId: "s1",
        rightExpanded: false,
      }),
    ).toBe(false);
    expect(
      isSessionVisibleInUi("s1", {
        pathname: "/settings/general",
        activeSessionId: "s1",
        rightExpanded: false,
      }),
    ).toBe(false);
    expect(
      isSessionVisibleInUi("s1", { pathname: "/", activeSessionId: "s1", rightExpanded: true }),
    ).toBe(false);

    // 多分屏可见会话集合：任意已打开窗格里的会话都视为当前可见
    const visible = new Set(["s1", "s2"]);
    expect(
      isSessionVisibleInUi("s1", {
        pathname: "/",
        activeSessionId: "s1",
        visibleSessionIds: visible,
        rightExpanded: false,
      }),
    ).toBe(true);
    expect(
      isSessionVisibleInUi("s2", {
        pathname: "/",
        activeSessionId: "s1",
        visibleSessionIds: visible,
        rightExpanded: false,
      }),
    ).toBe(true);
    expect(
      isSessionVisibleInUi("s3", {
        pathname: "/",
        activeSessionId: "s1",
        visibleSessionIds: visible,
        rightExpanded: false,
      }),
    ).toBe(false);
    expect(
      isSessionVisibleInUi("s2", {
        pathname: "/",
        activeSessionId: "s1",
        visibleSessionIds: visible,
        rightExpanded: true,
      }),
    ).toBe(false);
  });

  it("识别各种主动取消的错误", () => {
    expect(isCancelledPromptError({ code: -32800, message: "Request cancelled" })).toBe(true);
    expect(
      isCancelledPromptError(Object.assign(new Error("aborted"), { name: "AbortError" })),
    ).toBe(true);
    expect(isCancelledPromptError(new Error("任务已取消"))).toBe(true);
    expect(isCancelledPromptError(new Error("Request canceled by user"))).toBe(true);
    expect(isCancelledPromptError(new Error("网络连接超时"))).toBe(false);
  });

  it("清理 Markdown、代码围栏及注入标签生成单行摘要", () => {
    const raw = [
      "<sololab_memory>\n内部记忆\n</sololab_memory>",
      "## 修复完成",
      "",
      "已经更新 [notifications.ts](file:///tmp/notifications.ts) 中的 `foo_bar` 逻辑：",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "- **单测** 全部通过",
    ].join("\n");

    const summary = summarizeMarkdownForNotification(raw, 120);
    expect(summary).not.toContain("内部记忆");
    expect(summary).toContain("修复完成");
    expect(summary).toContain("notifications.ts");
    expect(summary).toContain("foo_bar");
    expect(summary).toContain("[代码]");
    expect(summary).toContain("单测 全部通过");
    expect(summary).not.toContain("\n");
  });

  it("为各类工具权限请求生成清晰的通知内容", () => {
    const makePermission = (override: Partial<PendingPermission>): PendingPermission => ({
      requestId: "perm-1",
      sessionId: "s1",
      options: [],
      toolCall: {
        toolCallId: "tc-1",
        kind: "execute",
        title: "运行终端命令",
        rawInput: { command: "pnpm check:pr" },
      },
      ...override,
    });

    expect(
      buildPermissionNotification({
        permission: makePermission({}),
        sessionTitle: "重构登录流程",
        isSessionActiveInUi: false,
        silent: false,
      }),
    ).toEqual({
      kind: "permission",
      tag: "perm:perm-1",
      title: "需要允许运行命令",
      subtitle: "重构登录流程",
      body: "运行终端命令：pnpm check:pr",
      sessionId: "s1",
      isSessionActiveInUi: false,
      silent: false,
      oncePerTag: true,
    });

    const editPerm = buildPermissionNotification({
      permission: makePermission({
        requestId: "perm-2",
        toolCall: {
          toolCallId: "tc-2",
          kind: "edit",
          title: "edit_file",
          rawInput: { file_path: "src/main/index.ts" },
        },
      }),
      sessionTitle: "",
      isSessionActiveInUi: true,
      silent: true,
    });
    expect(editPerm.title).toBe("需要允许修改文件");
    expect(editPerm.subtitle).toBe("Coding 对话");
    expect(editPerm.body).toBe("edit_file：src/main/index.ts");
    expect(editPerm.silent).toBe(true);

    const xaiPerm = buildPermissionNotification({
      permission: makePermission({
        requestId: "perm-3",
        toolCall: {
          toolCallId: "tc-3",
          kind: "fetch",
          _meta: { "x.ai/tool": { input: "https://example.com/api" } },
        },
      }),
      sessionTitle: "接口调试",
      isSessionActiveInUi: false,
      silent: false,
    });
    expect(xaiPerm.title).toBe("需要允许访问网络");
    expect(xaiPerm.body).toBe("https://example.com/api");

    const readPerm = buildPermissionNotification({
      permission: makePermission({
        requestId: "perm-4",
        toolCall: {
          toolCallId: "tc-4",
          kind: "read",
          locations: [{ path: "README.md", line: 12 }],
        },
      }),
      sessionTitle: "阅读文档",
      isSessionActiveInUi: false,
      silent: false,
    });
    expect(readPerm.title).toBe("需要允许读取内容");
    expect(readPerm.body).toBe("README.md:12");
  });

  it("识别正常完成、待回答决策提问、失败、需要登录以及跳过已取消轮次", () => {
    const completedTurn: AgentTurn = {
      id: "t-1",
      status: "completed",
      items: [
        { id: "u-1", type: "userMessage", blocks: [{ type: "text", text: "帮我修 bug" }] },
        {
          id: "m-1",
          type: "agentMessage",
          text: "问题已经定位并修复完成，所有测试均已通过。",
          blocks: [{ type: "text", text: "问题已经定位并修复完成，所有测试均已通过。" }],
        },
      ],
    };
    expect(
      buildTurnNotification({
        sessionId: "s1",
        sessionTitle: "Bug 修复",
        turn: completedTurn,
        outcome: "completed",
        isSessionActiveInUi: false,
        silent: false,
      }),
    ).toEqual({
      kind: "completed",
      tag: "session:s1",
      title: "Agent 已完成任务",
      subtitle: "Bug 修复",
      body: "问题已经定位并修复完成，所有测试均已通过。",
      sessionId: "s1",
      isSessionActiveInUi: false,
      silent: false,
    });

    const decisionTurn: AgentTurn = {
      id: "t-2",
      status: "completed",
      items: [
        {
          id: "tool-ask",
          type: "toolCall",
          toolCallId: "ask-1",
          name: "ask_question",
          title: "Run ask_question",
          kind: "other",
          status: "completed",
          content: [],
          locations: [],
          rawInput: {
            questions: [
              {
                header: "存储方案",
                question: "希望通知设置存在哪里？",
                options: ["localStorage", "SQLite"],
              },
              {
                question: "默认是否开启声音？",
                options: ["开启", "关闭"],
              },
            ],
          },
        },
      ],
    };
    expect(
      buildTurnNotification({
        sessionId: "s2",
        sessionTitle: "功能规划",
        turn: decisionTurn,
        outcome: "completed",
        isSessionActiveInUi: false,
        silent: false,
      }),
    ).toEqual({
      kind: "decision",
      tag: "session:s2",
      title: "需要你的决策",
      subtitle: "功能规划",
      body: "存储方案：希望通知设置存在哪里？（共 2 题）",
      sessionId: "s2",
      isSessionActiveInUi: false,
      silent: false,
    });

    const failedTurn: AgentTurn = {
      id: "t-3",
      status: "failed",
      error: "请先完成登录",
      items: [],
    };
    expect(
      buildTurnNotification({
        sessionId: "s3",
        sessionTitle: "会话 3",
        turn: failedTurn,
        outcome: "failed",
        error: "请先完成登录",
        isAuthRequired: true,
        isSessionActiveInUi: false,
        silent: true,
      }),
    ).toEqual({
      kind: "failed",
      tag: "session:s3",
      title: "Agent 需要重新登录",
      subtitle: "会话 3",
      body: "请先完成登录",
      sessionId: "s3",
      isSessionActiveInUi: false,
      silent: true,
    });

    const cancelledTurn: AgentTurn = {
      id: "t-4",
      status: "cancelled",
      stopReason: "cancelled",
      items: [],
    };
    expect(
      buildTurnNotification({
        sessionId: "s4",
        sessionTitle: "会话 4",
        turn: cancelledTurn,
        outcome: "completed",
        isSessionActiveInUi: false,
        silent: false,
      }),
    ).toBeNull();
  });
});
