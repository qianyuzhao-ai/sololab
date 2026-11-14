import { describe, expect, it, vi } from "vitest";
import { NoteAISaveGuard } from "../src/pages/notes/note-ai-save-guard.ts";

describe("AI 建议与保存", () => {
  it("临时建议不保存，关闭后保存最终文档", async () => {
    let open = true;
    const save = vi.fn();
    const guard = new NoteAISaveGuard({
      isOpen: () => open,
      abort: async () => {},
      reject() {},
      save,
    });
    guard.changed();
    expect(save).not.toHaveBeenCalled();
    open = false;
    guard.closed();
    await Promise.resolve();
    expect(save).toHaveBeenCalledOnce();
  });

  it("MCP 更新先取消和拒绝建议，顺序应用后只存最新结果", async () => {
    let open = true;
    let text = "临时建议";
    const saved: string[] = [];
    const order: string[] = [];
    const guard = new NoteAISaveGuard({
      isOpen: () => open,
      abort: async () => {
        order.push("abort");
      },
      reject: () => {
        order.push("reject");
        open = false;
        text = "原文";
        guard.closed();
      },
      save: () => saved.push(text),
    });
    const first = guard.external(() => {
      order.push("first");
      text = "MCP 1";
      guard.changed();
    });
    const second = guard.external(() => {
      order.push("second");
      text = "MCP 2";
      guard.changed();
    });
    await Promise.all([first, second]);
    expect(order).toEqual(["abort", "reject", "first", "second"]);
    expect(saved).toEqual(["MCP 2"]);
  });

  it("切换笔记后，晚到的关闭事件和外部操作不保存", async () => {
    const save = vi.fn();
    const change = vi.fn();
    const guard = new NoteAISaveGuard({
      isOpen: () => false,
      abort: async () => {},
      reject() {},
      save,
    });
    guard.closed();
    const pending = guard.external(change);
    guard.dispose();
    await pending;
    expect(save).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
  });
});
