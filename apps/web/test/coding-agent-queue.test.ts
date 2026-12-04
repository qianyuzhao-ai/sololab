import type { AgentPromptInput } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import { createPromptQueueController, type QueuedPrompt } from "../src/lib/coding/agent-queue.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("ACP prompt 调度与排队发送", () => {
  it("首轮 prompt 挂起时可立刻入队第二条消息，首轮结束后自动依次派发", async () => {
    const snapshots: QueuedPrompt[][] = [];
    const controller = createPromptQueueController((next) => snapshots.push(next));

    const calls: { sessionId: string; text: string; gate: ReturnType<typeof deferred<boolean>> }[] =
      [];
    const execute = (sessionId: string, blocks: AgentPromptInput[]) => {
      const text = blocks[0]?.type === "text" ? blocks[0].text : "";
      const gate = deferred<boolean>();
      calls.push({ sessionId, text, gate });
      return gate.promise;
    };

    // 第一轮发出后不阻塞调用方，立刻进入 running 状态。
    const firstFlow = controller.launch("sess-1", [{ type: "text", text: "第一条" }], execute);
    expect(controller.isRunning("sess-1")).toBe(true);
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.text).toBe("第一条");

    // 第一轮仍挂起时，用户把第二条和第三条加入队列。
    controller.enqueue({
      id: "q-2",
      sessionId: "sess-1",
      label: "第二条",
      prompt: [{ type: "text", text: "第二条" }],
    });
    controller.enqueue({
      id: "q-3",
      sessionId: "sess-1",
      label: "第三条",
      prompt: [{ type: "text", text: "第三条" }],
    });
    expect(controller.hasWaiting("sess-1")).toBe(true);
    expect(controller.hasWaiting("sess-other")).toBe(false);
    expect(controller.getQueue().map((q) => [q.id, q.status])).toEqual([
      ["q-2", "waiting"],
      ["q-3", "waiting"],
    ]);

    // 第一轮结束 → 自动发送第二条。
    calls[0]?.gate.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(2);
    expect(calls[1]?.text).toBe("第二条");
    expect(controller.hasWaiting("sess-1")).toBe(true);
    expect(controller.getQueue().map((q) => [q.id, q.status])).toEqual([
      ["q-2", "sending"],
      ["q-3", "waiting"],
    ]);

    // 第二轮结束 → 自动发送第三条。
    calls[1]?.gate.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(3);
    expect(calls[2]?.text).toBe("第三条");
    expect(controller.hasWaiting("sess-1")).toBe(false);

    // 第三轮结束 → 队列清空、running 释放。
    calls[2]?.gate.resolve(true);
    await firstFlow;
    expect(controller.getQueue()).toEqual([]);
    expect(controller.isRunning("sess-1")).toBe(false);
    expect(snapshots.length).toBeGreaterThan(0);
  });

  it("排队消息失败时标记为 failed，重试后重新派发成功", async () => {
    const controller = createPromptQueueController();
    let attempt = 0;
    const execute = async (_sessionId: string, blocks: AgentPromptInput[]) => {
      const text = blocks[0]?.type === "text" ? blocks[0].text : "";
      if (text === "排队消息" && attempt++ === 0) {
        throw new Error("网络波动");
      }
      return true;
    };

    controller.enqueue({
      id: "q-fail",
      sessionId: "sess-2",
      label: "排队消息",
      prompt: [{ type: "text", text: "排队消息" }],
    });

    await controller.launch("sess-2", [{ type: "text", text: "首条" }], execute);
    expect(controller.getQueue().map((q) => [q.id, q.status])).toEqual([["q-fail", "failed"]]);
    expect(controller.isRunning("sess-2")).toBe(false);

    controller.retry("q-fail");
    await controller.drain("sess-2", execute);
    expect(controller.getQueue()).toEqual([]);
    expect(controller.isRunning("sess-2")).toBe(false);
  });

  it("插话会取消当前轮并插到已有排队消息最前，原轮结束后立刻先发插话", async () => {
    const controller = createPromptQueueController();
    const calls: { sessionId: string; text: string; gate: ReturnType<typeof deferred<boolean>> }[] =
      [];
    let cancelCount = 0;
    const execute = (sessionId: string, blocks: AgentPromptInput[]) => {
      const text = blocks[0]?.type === "text" ? blocks[0].text : "";
      const gate = deferred<boolean>();
      calls.push({ sessionId, text, gate });
      return gate.promise;
    };

    const flow = controller.launch("sess-3", [{ type: "text", text: "第一轮" }], execute);
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["第一轮"]);

    controller.enqueue({
      id: "q-normal",
      sessionId: "sess-3",
      label: "普通排队",
      prompt: [{ type: "text", text: "普通排队" }],
    });

    await controller.steer(
      {
        id: "q-steer",
        sessionId: "sess-3",
        label: "紧急插话",
        prompt: [{ type: "text", text: "紧急插话" }],
      },
      async () => {
        cancelCount += 1;
      },
      execute,
    );
    expect(cancelCount).toBe(1);
    expect(controller.isSteering("sess-3")).toBe(true);
    expect(controller.isSteering("sess-other")).toBe(false);
    expect(controller.getQueue().map((q) => [q.id, q.priority, q.status])).toEqual([
      ["q-steer", "steer", "waiting"],
      ["q-normal", "queue", "waiting"],
    ]);

    // 即使第一轮因取消而抛错，插话仍会立刻发出，随后再发普通排队消息。
    calls[0]?.gate.reject(new Error("cancelled"));
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.isSteering("sess-3")).toBe(false);
    expect(calls.map((c) => c.text)).toEqual(["第一轮", "紧急插话"]);

    calls[1]?.gate.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["第一轮", "紧急插话", "普通排队"]);

    calls[2]?.gate.resolve(true);
    await flow;
    expect(controller.getQueue()).toEqual([]);
    expect(controller.isRunning("sess-3")).toBe(false);
  });
});
