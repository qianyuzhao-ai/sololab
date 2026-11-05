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
    await queue.deliver();
    expect(completeTask).toHaveBeenCalledWith("结果");
  });
  it("反问同样延后；一轮只接受一个结束动作", async () => {
    const { queue, askRequester, completeTask } = setup();
    await queue.context.askRequester("问题");
    expect((await queue.context.completeTask("结果")).ok).toBe(false);
    expect(askRequester).not.toHaveBeenCalled();
    await queue.deliver();
    expect(askRequester).toHaveBeenCalledWith("问题");
    expect(completeTask).not.toHaveBeenCalled();
  });
  it("超限或取消时不调用 deliver，就不会发出成功通知", async () => {
    const { queue, completeTask } = setup();
    await queue.context.completeTask("结果");
    expect(completeTask).not.toHaveBeenCalled();
  });
});
