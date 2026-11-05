import { describe, expect, it, vi } from "vitest";
import type { ToolContext } from "../src/tools/index.ts";
import { deferTaskReport } from "../src/tools/task-report.ts";

const unused = async () => ({ ok: false as const, error: "unused" });
function setup() {
  const completeTask = vi.fn().mockResolvedValue({ ok: true }),
    askRequester = vi.fn().mockResolvedValue({ ok: true });
  const context: ToolContext = {
    now: () => new Date(),
    listWorkers: async () => [],
    delegate: unused,
    getTask: unused,
    replyTask: unused,
    cancelTask: unused,
    completeTask,
    askRequester,
  };
  return { queue: deferTaskReport(context), completeTask, askRequester };
}
describe("任务结果等待预算结算", () => {
  it("接到 complete_task 不先修改任务，结算允许后才交回", async () => {
    const { queue, completeTask } = setup();
    await queue.context.completeTask("结果");
    expect(completeTask).not.toHaveBeenCalled();
    expect(await queue.deliver(null)).toBeNull();
    expect(completeTask).toHaveBeenCalledWith("结果");
  });
  it("反问同样延后；一轮只接受一个结束动作", async () => {
    const { queue, askRequester, completeTask } = setup();
    await queue.context.askRequester("问题");
    expect((await queue.context.completeTask("结果")).ok).toBe(false);
    expect(askRequester).not.toHaveBeenCalled();
    await queue.deliver(null);
    expect(askRequester).toHaveBeenCalledWith("问题");
    expect(completeTask).not.toHaveBeenCalled();
  });
  it("超限或取消时不调用 deliver，就不会发出成功通知", async () => {
    const { queue, completeTask } = setup();
    await queue.context.completeTask("结果");
    expect(completeTask).not.toHaveBeenCalled();
  });
  it("交回结果的最后一步超了预算：照样完成任务，这一轮不算出错", async () => {
    const { queue, completeTask } = setup();
    await queue.context.completeTask("结果");
    const over = { code: "budget_exceeded" as const, detail: "超出单任务上限" };
    expect(await queue.deliver(over)).toBeNull();
    expect(completeTask).toHaveBeenCalledWith("结果");
  });
  it("提问那一步超了预算：不转问题，任务按超预算失败", async () => {
    const { queue, askRequester } = setup();
    await queue.context.askRequester("问题");
    const over = { code: "budget_exceeded" as const, detail: "超出单任务上限" };
    expect(await queue.deliver(over)).toEqual(over);
    expect(askRequester).not.toHaveBeenCalled();
  });
  it("没交结果就超了预算、或者是别的错误：都不交，原样返回错误", async () => {
    const { queue, completeTask } = setup();
    const over = { code: "budget_exceeded" as const, detail: "超出" };
    expect(await queue.deliver(over)).toEqual(over);
    await queue.context.completeTask("结果");
    const other = { code: "internal" as const, detail: "出错了" };
    expect(await queue.deliver(other)).toEqual(other);
    expect(completeTask).not.toHaveBeenCalled();
  });
  it("交回时 UserDO 拒绝（比如任务已被取消）：这一轮算出错", async () => {
    const { queue, completeTask } = setup();
    completeTask.mockResolvedValueOnce({ ok: false, error: "任务已经结束了" });
    await queue.context.completeTask("结果");
    expect(await queue.deliver(null)).toEqual({ code: "internal", detail: "任务已经结束了" });
  });
});
