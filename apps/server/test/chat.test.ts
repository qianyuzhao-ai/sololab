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

function setup(db = new DatabaseSync(":memory:")) {
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.reduce((q, s, i) => q + s + (i < values.length ? "?" : ""), "");
    return db.prepare(query).all(...(values as never[]));
  }) as Sql;
  let t = 1_000;
  let n = 0;
  return new ChatStore(
    sql,
    () => t++,
    () => `m${++n}`,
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

  it("启动时把卡在 streaming 的回复标成出错", () => {
    const store = setup();
    const r = store.startAssistant("m");
    store.saveProgress(r.id, text("写到一半"));
    const closed = store.closeDangling();
    expect(closed[0]).toMatchObject({ id: r.id, status: "error", parts: text("写到一半") });
    expect(closed[0]?.error?.code).toBe("internal");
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
