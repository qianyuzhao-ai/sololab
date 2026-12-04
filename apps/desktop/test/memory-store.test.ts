import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MemoryError,
  MemoryStore,
  parseMemoryCreateInput,
  parseMemorySettingsInput,
  parseMemoryUpdateInput,
} from "../src/main/memory-store.ts";
import {
  MAX_MEMORY_CONTENT_LENGTH,
  MAX_PINNED_MEMORIES,
  stripInjectedMemoryText,
  wrapInjectedMemoryBlock,
} from "../src/shared/memory.ts";

const stores: MemoryStore[] = [];

function makeStore(startMs = 1_700_000_000_000) {
  let nowMs = startMs;
  const dir = mkdtempSync(join(tmpdir(), "sololab-memory-store-"));
  const store = new MemoryStore(dir, {
    now: () => {
      nowMs += 1000;
      return new Date(nowMs);
    },
  });
  stores.push(store);
  return store;
}

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

describe("MemoryStore", () => {
  it("支持新增、列表、更新、删除与清空，并触发变更事件", () => {
    const store = makeStore();
    let events = 0;
    const off = store.subscribe(() => {
      events += 1;
    });

    const a = store.create({ content: "  回复用中文，代码注释也用中文  ", pinned: true });
    const b = store.create({ content: "包管理默认用 pnpm", pinned: false, source: "agent" });
    expect(a.content).toBe("回复用中文，代码注释也用中文");
    expect(a.source).toBe("user");
    expect(b.pinned).toBe(false);
    expect(b.source).toBe("agent");
    expect(events).toBe(2);

    // 常驻排在前面，其次按更新时间倒序
    expect(store.list().map((item) => item.id)).toEqual([a.id, b.id]);

    const updated = store.update(b.id, { content: "包管理优先使用 pnpm", pinned: true });
    expect(updated.content).toBe("包管理优先使用 pnpm");
    expect(updated.pinned).toBe(true);

    store.remove(a.id);
    expect(store.list().map((item) => item.id)).toEqual([b.id]);

    expect(store.clear()).toBe(1);
    expect(store.list()).toEqual([]);
    expect(store.clear()).toBe(0);
    off();
  });

  it("校验空内容与 500 字长度上限，不存在的 id 抛 not-found", () => {
    const store = makeStore();
    expect(() => store.create({ content: "   " })).toThrowError(MemoryError);
    expect(() => store.create({ content: "a".repeat(MAX_MEMORY_CONTENT_LENGTH + 1) })).toThrowError(
      MemoryError,
    );
    expect(() => store.update("missing", { content: "hi" })).toThrowError(MemoryError);
    expect(() => store.remove("missing")).toThrowError(MemoryError);
  });

  it("相同内容自动去重刷新时间，常驻满 50 条时 agent 自动降级为按需检索", () => {
    const store = makeStore();
    const first = store.record({ content: "Prefer TypeScript strict mode", pinned: true });
    const dup = store.record({ content: "  prefer typescript strict mode ", pinned: true });
    expect(dup.deduplicated).toBe(true);
    expect(dup.item.id).toBe(first.item.id);
    expect(store.list()).toHaveLength(1);

    for (let i = 1; i < MAX_PINNED_MEMORIES; i += 1) {
      store.create({ content: `常驻习惯 ${i}`, pinned: true, source: "user" });
    }
    expect(store.pinned()).toHaveLength(MAX_PINNED_MEMORIES);

    // 用户手动继续添加常驻应报错
    expect(() =>
      store.create({ content: "第 51 条常驻", pinned: true, source: "user" }),
    ).toThrowError(MemoryError);

    // Agent 写入时自动降级为按需检索，不报错
    const demoted = store.record({ content: "Agent 第 51 条", pinned: true, source: "agent" });
    expect(demoted.pinnedDemoted).toBe(true);
    expect(demoted.item.pinned).toBe(false);
  });

  it("支持中英文多关键词检索排序，并尊重 enabled 开关控制 promptContext", () => {
    const store = makeStore();
    const m1 = store.create({ content: "回答保持简洁，不要客套", pinned: true });
    const m2 = store.create({ content: "Mac 开发优先用 TypeScript 和 pnpm", pinned: false });
    store.create({ content: "喜欢深色模式", pinned: false });

    expect(store.search("pnpm TypeScript").map((item) => item.id)).toEqual([m2.id]);
    expect(store.search("简洁").map((item) => item.id)).toEqual([m1.id]);
    expect(store.search("").length).toBe(3);

    expect(store.promptContext()).toContain(m1.content);
    expect(store.promptContext()).not.toContain(m2.content);

    store.saveSettings({ enabled: false });
    expect(store.getSettings()).toEqual({ enabled: false });
    expect(store.promptContext()).toBe("");
  });

  it("wrapInjectedMemoryBlock 与 stripInjectedMemoryText 可干净剥离注入块", () => {
    const wrapped = wrapInjectedMemoryBlock("常驻记忆内容");
    expect(stripInjectedMemoryText(`你好\n${wrapped}`)).toBe("你好");
    expect(stripInjectedMemoryText(wrapped)).toBe("");
    expect(stripInjectedMemoryText("普通消息\n第二行")).toBe("普通消息\n第二行");
    expect(stripInjectedMemoryText("你好\n<sololab_memory>\n尚未闭合的流")).toBe("你好");
  });

  it("parseMemoryCreateInput / Update / Settings 正确校验 source 与可选字段", () => {
    expect(
      parseMemoryCreateInput({ content: "习惯及时 commit", pinned: true, source: "user" }),
    ).toEqual({
      content: "习惯及时 commit",
      pinned: true,
      source: "user",
    });
    expect(parseMemoryCreateInput({ content: "agent 记的", source: "agent" })).toEqual({
      content: "agent 记的",
      pinned: undefined,
      source: "agent",
    });
    expect(parseMemoryCreateInput({ content: "省略来源" })).toEqual({
      content: "省略来源",
      pinned: undefined,
      source: "user",
    });
    expect(() => parseMemoryCreateInput({ content: "非法来源", source: "unknown" })).toThrowError(
      "记忆来源格式不对",
    );
    expect(parseMemoryUpdateInput({ content: "改", pinned: false })).toEqual({
      content: "改",
      pinned: false,
    });
    expect(parseMemorySettingsInput({ enabled: false })).toEqual({ enabled: false });
  });
});
