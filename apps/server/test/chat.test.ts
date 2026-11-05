/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import { type ChatMessage, type MessagePart, messageText, type ToolPart } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import {
  buildContext,
  buildSystemPrompt,
  classifyError,
  toPreview,
  withLiveParts,
} from "../src/chat/context.ts";
import { ChatStore } from "../src/chat/store.ts";
import type { Sql } from "../src/providers/store.ts";

const text = (t: string): MessagePart[] => (t ? [{ type: "text", text: t }] : []);

function setup(db = new DatabaseSync(":memory:"), session?: string) {
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.reduce((q, s, i) => q + s + (i < values.length ? "?" : ""), "");
    return db.prepare(query).all(...(values as never[]));
  }) as Sql;
  let t = 1_000;
  let n = 0;
  return new ChatStore(
    sql,
    () => t++,
    () => `m${session ?? ""}${++n}`,
    session,
  );
}

describe("消息存取", () => {
  it("seq 一直往上加；after 只给更新的", () => {
    const store = setup();
    const a = store.addUser("你好");
    const b = store.startAssistant("deepseek-chat");
    expect([a.seq, b.seq]).toEqual([1, 2]);
    expect(b).toMatchObject({
      role: "assistant",
      status: "streaming",
      parts: [],
      model: "deepseek-chat",
    });
    expect(store.after(1).map((m) => m.id)).toEqual([b.id]);
  });

  it("生成中落库进度；结束时写最终状态", () => {
    const store = setup();
    const r = store.startAssistant("m");
    store.saveProgress(r.id, text("一半"));
    expect(store.get(r.id)?.parts).toEqual(text("一半"));
    store.finish(r.id, { parts: text("完整的回复"), status: "done", error: null });
    expect(store.get(r.id)).toMatchObject({ parts: text("完整的回复"), status: "done" });
    // 结束以后再来的进度不能覆盖
    store.saveProgress(r.id, text("迟到的"));
    expect(store.get(r.id)?.parts).toEqual(text("完整的回复"));
  });

  it("after 有上限时，取最新的那几条，按顺序返回", () => {
    const store = setup();
    for (let i = 0; i < 5; i++) store.addUser(`第 ${i} 条`);
    expect(store.after(0, 2).map(messageText)).toEqual(["第 3 条", "第 4 条"]);
  });

  it("已存的多步用量随任务历史返回；旧消息没有用量则为 null", () => {
    const store = setup(undefined, "task-1");
    const user = store.addUser("查资料");
    const r = store.startAssistant("test");
    store.finish(r.id, {
      parts: text("结果"),
      status: "done",
      error: null,
      usage: { inputTokens: 300, outputTokens: 80, totalTokens: 380 },
    });
    expect(store.get(user.id)?.usage).toBeNull();
    expect(store.page(0).messages[1]?.usage).toEqual({
      inputTokens: 300,
      outputTokens: 80,
      totalTokens: 380,
    });
  });

  it("启动时把所有会话里卡在 streaming 的回复标成出错，并说明属于哪个会话", () => {
    const db = new DatabaseSync(":memory:");
    const store = setup(db);
    const task = setup(db, "task-1");
    const r = store.startAssistant("m");
    store.saveProgress(r.id, text("写到一半"));
    task.startAssistant("m");
    const closed = store.closeDangling();
    expect(closed.map((c) => c.session).sort()).toEqual(["main", "task-1"]);
    expect(closed.find((c) => c.session === "main")?.message).toMatchObject({
      id: r.id,
      status: "error",
      parts: text("写到一半"),
    });
    expect(store.get(r.id)?.error?.code).toBe("internal");
  });

  it("会话互相隔离：各看各的消息", () => {
    const db = new DatabaseSync(":memory:");
    const main = setup(db);
    const task = setup(db, "task-1");
    main.addUser("跟用户聊");
    task.addUser("任务：查资料");
    task.addEvent([]);
    expect(main.after(0).map(messageText)).toEqual(["跟用户聊"]);
    expect(task.after(0).map((m) => m.role)).toEqual(["user", "event"]);
    expect(main.last()?.role).toBe("user");
    // 工作 agent 的窗口要看全部会话：按 seq 排，带上属于哪个会话
    expect(main.allSessionsAfter(0).map((m) => m.sessionId)).toEqual(["main", "task-1", "task-1"]);
  });

  it("工具片段原样存取；text 列只有正文（预览用）", () => {
    const store = setup();
    const r = store.startAssistant("m");
    const parts: MessagePart[] = [
      { type: "reasoning", text: "想想" },
      { type: "tool", toolCallId: "c", toolName: "t", input: { a: 1 }, state: "done", output: 2 },
      { type: "text", text: "答案" },
    ];
    store.finish(r.id, { parts, status: "done", error: null });
    expect(store.get(r.id)?.parts).toEqual(parts);
    expect(store.lastWithText()?.id).toBe(r.id);
  });

  it("任务分页按最早的开始，超过 200 条和交错的主对话也不丢", () => {
    const db = new DatabaseSync(":memory:");
    const task = setup(db, "task-long");
    const main = setup(db);
    for (let i = 0; i < 205; i++) {
      task.addUser(`任务 ${i}`);
      main.addUser(`普通聊天 ${i}`);
    }
    const a = task.page(0);
    const b = task.page(a.messages.at(-1)?.seq ?? 0);
    const c = task.page(b.messages.at(-1)?.seq ?? 0);
    expect([a.hasMore, b.hasMore, c.hasMore]).toEqual([true, true, false]);
    const all = [...a.messages, ...b.messages, ...c.messages];
    expect(all.map(messageText)).toEqual(Array.from({ length: 205 }, (_, i) => `任务 ${i}`));
    expect(all.every((m) => m.sessionId === "task-long")).toBe(true);
    expect(task.page(all.at(-1)?.seq ?? 0)).toEqual({ messages: [], hasMore: false });
  });

  it("老表（P0 只有 text 列）迁移成片段；跑两次结果一样", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, role TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, error_json TEXT, model TEXT,
      usage_json TEXT, created_at INTEGER NOT NULL)`);
    db.exec(`INSERT INTO messages (id, role, text, status, created_at) VALUES
      ('a', 'user', '你好', 'done', 1), ('b', 'assistant', '', 'error', 2)`);
    const first = setup(db).after(0);
    expect(first.map((m) => m.parts)).toEqual([text("你好"), []]);
    expect(setup(db).after(0)).toEqual(first);
  });
});

describe("系统提示词", () => {
  it("人格 + 关于你，空的部分不写", () => {
    expect(
      buildSystemPrompt("说话简洁。", { name: "QY", background: "", preferences: "先给结论" }),
    ).toBe("说话简洁。\n\n关于用户：\n称呼：QY\n偏好：先给结论");
    expect(buildSystemPrompt("", { name: "", background: "", preferences: "" })).toBe("");
  });
});

describe("上下文", () => {
  const msg = (over: Partial<ChatMessage> & { text?: string }): ChatMessage => {
    const { text: t, ...rest } = over;
    return {
      id: "x",
      seq: 1,
      sessionId: "main",
      role: "user",
      parts: text(t ?? "hi"),
      status: "done",
      error: null,
      model: null,
      createdAt: 0,
      ...rest,
    };
  };
  const tool = (over: Partial<ToolPart>): ToolPart => ({
    type: "tool",
    toolCallId: "c1",
    toolName: "current_time",
    input: {},
    state: "done",
    output: { now: "12:00" },
    ...over,
  });

  it("空的出错回复不带；停止的、出错但有内容的照常带", () => {
    const ctx = buildContext([
      msg({ text: "问题一" }),
      msg({ role: "assistant", text: "", status: "error" }),
      msg({ text: "问题二" }),
      msg({ role: "assistant", text: "答到一半", status: "stopped" }),
      msg({ role: "assistant", text: "正在写", status: "streaming" }),
    ]);
    expect(ctx).toEqual([
      { role: "user", content: "问题一" },
      { role: "user", content: "问题二" },
      { role: "assistant", content: [{ type: "text", text: "答到一半" }] },
    ]);
  });

  it("文字、工具、文字 → assistant（文字 + 调用）、tool（结果）、assistant（文字）", () => {
    const ctx = buildContext([
      msg({
        role: "assistant",
        parts: [
          { type: "reasoning", text: "不带" },
          { type: "text", text: "我查一下" },
          tool({}),
          tool({ toolCallId: "c2", state: "error", error: "不认识的时区", output: undefined }),
          { type: "text", text: "现在 12 点" },
        ],
      }),
    ]);
    expect(ctx).toEqual([
      {
        role: "assistant",
        content: [
          { type: "text", text: "我查一下" },
          { type: "tool-call", toolCallId: "c1", toolName: "current_time", input: {} },
          { type: "tool-call", toolCallId: "c2", toolName: "current_time", input: {} },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "c1",
            toolName: "current_time",
            output: { type: "json", value: { now: "12:00" } },
          },
          {
            type: "tool-result",
            toolCallId: "c2",
            toolName: "current_time",
            output: { type: "error-text", value: "不认识的时区" },
          },
        ],
      },
      { role: "assistant", content: [{ type: "text", text: "现在 12 点" }] },
    ]);
  });

  it("任务通知 → 一条 user 消息，写明是通知、带 task_id", () => {
    const ctx = buildContext([
      msg({
        role: "event",
        parts: [
          {
            type: "task",
            taskId: "t1",
            agentId: "w1",
            agentName: "研究员",
            event: "needs_input",
            brief: "查 DO 计费",
            text: "按哪个地区？",
          },
        ],
      }),
    ]);
    expect(ctx).toHaveLength(1);
    expect(ctx[0]?.role).toBe("user");
    expect(String(ctx[0]?.content)).toContain(
      "【任务通知】（task_id: t1）研究员 做任务时提了个问题：按哪个地区？",
    );
    expect(String(ctx[0]?.content)).toContain("reply_task");
  });

  it("没跑完的工具调用整个不带", () => {
    const ctx = buildContext([
      msg({ role: "assistant", status: "error", parts: [tool({ state: "running" })] }),
    ]);
    expect(ctx).toEqual([]);
  });
});

describe("错误分类", () => {
  it("按状态码分", () => {
    expect(classifyError({ statusCode: 401 }).code).toBe("unauthorized");
    expect(classifyError({ statusCode: 429 }).code).toBe("rate_limited");
    expect(classifyError({ statusCode: 500 }).code).toBe("provider_error");
  });

  it("包在里面的也认得（重试后的错误、cause）", () => {
    expect(classifyError({ lastError: { statusCode: 403 } }).code).toBe("unauthorized");
    expect(classifyError({ cause: { statusCode: 429 } }).code).toBe("rate_limited");
  });

  it("网络错误 → 连不上；其他 → 内部错误", () => {
    expect(classifyError(new TypeError("fetch failed")).code).toBe("unreachable");
    expect(classifyError(new Error("boom")).code).toBe("internal");
  });
});

describe("多端同步", () => {
  const msg = (over: Partial<ChatMessage>): ChatMessage => ({
    id: "r",
    seq: 2,
    sessionId: "main",
    role: "assistant",
    parts: text("库里落后的"),
    status: "streaming",
    error: null,
    model: null,
    createdAt: 5,
    ...over,
  });

  it("sync 时正在生成的回复用内存里的实时片段", () => {
    const out = withLiveParts([msg({})], { messageId: "r", parts: text("库里落后的，加上最新的") });
    expect(out[0]?.parts).toEqual(text("库里落后的，加上最新的"));
  });

  it("几个会话同时在生成：每条都换成自己的实时片段", () => {
    const out = withLiveParts(
      [msg({}), msg({ id: "t", sessionId: "task-1" })],
      [
        { messageId: "r", parts: text("主对话最新") },
        { messageId: "t", parts: text("任务最新") },
      ],
    );
    expect(out.map((m) => messageText(m))).toEqual(["主对话最新", "任务最新"]);
  });

  it("已经结束的、或者没在生成的，不动", () => {
    expect(
      withLiveParts([msg({ status: "done" })], { messageId: "r", parts: text("x") })[0]?.parts,
    ).toEqual(text("库里落后的"));
    expect(withLiveParts([msg({})], null)[0]?.parts).toEqual(text("库里落后的"));
  });

  it("预览：只取正文，去换行，截到 100 个字", () => {
    const p = toPreview({
      role: "assistant",
      parts: [
        { type: "reasoning", text: "不算" },
        { type: "text", text: `第一行\n\n第二行${"字".repeat(200)}` },
      ],
      createdAt: 9,
    });
    expect(p.text.startsWith("第一行 第二行")).toBe(true);
    expect(p.text.length).toBe(100);
    expect(p.at).toBe(9);
  });
});
