import { describe, expect, it } from "vitest";
import {
  clearAllUnread,
  markSessionRead,
  markSessionUnread,
  markSessionUnreadManual,
  readUnreadSessionIds,
  resolveSessionIndicator,
  writeUnreadSessionIds,
} from "../src/lib/coding/session-unread.ts";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe("session-unread", () => {
  it("指示点按 审批 > 正在回复 > 未读完成 排序", () => {
    expect(
      resolveSessionIndicator({ hasPendingApproval: true, isRunning: true, isUnread: true }),
    ).toBe("approval");
    expect(
      resolveSessionIndicator({ hasPendingApproval: false, isRunning: true, isUnread: true }),
    ).toBe("running");
    expect(
      resolveSessionIndicator({ hasPendingApproval: false, isRunning: false, isUnread: true }),
    ).toBe("unread");
    expect(
      resolveSessionIndicator({ hasPendingApproval: false, isRunning: false, isUnread: false }),
    ).toBeUndefined();
  });

  it("后台会话完成时标记未读，当前正在看的会话不标记未读", () => {
    const initial = new Set<string>();
    const sameActive = markSessionUnread(initial, "s1", "s1");
    expect(sameActive).toBe(initial);
    expect(sameActive.size).toBe(0);

    const updated = markSessionUnread(initial, "s2", "s1");
    expect(updated.has("s2")).toBe(true);
    expect(markSessionUnread(updated, "s2", "s1")).toBe(updated);

    const cleared = markSessionRead(updated, "s2");
    expect(cleared.has("s2")).toBe(false);
    expect(markSessionRead(cleared, "s2")).toBe(cleared);

    // 多分屏时可见窗格集合中的所有会话都不标未读
    const visible = new Set(["s1", "s3"]);
    expect(markSessionUnread(initial, "s3", visible)).toBe(initial);
    expect(markSessionUnread(initial, "s4", visible).has("s4")).toBe(true);
  });

  it("支持读写持久化存储并在清空后移除键", () => {
    const storage = createMemoryStorage();
    expect(readUnreadSessionIds(storage).size).toBe(0);

    writeUnreadSessionIds(new Set(["s1", "s2"]), storage);
    expect(Array.from(readUnreadSessionIds(storage))).toEqual(["s1", "s2"]);

    writeUnreadSessionIds(new Set(), storage);
    expect(storage.length).toBe(0);
    expect(readUnreadSessionIds(storage).size).toBe(0);
  });

  it("支持手动标为未读与一键全部标为已读", () => {
    const initial = new Set<string>(["s1"]);
    const manual = markSessionUnreadManual(initial, "s2");
    expect(Array.from(manual)).toEqual(["s1", "s2"]);
    expect(markSessionUnreadManual(manual, "s2")).toBe(manual);

    const cleared = clearAllUnread();
    expect(cleared.size).toBe(0);
  });
});
