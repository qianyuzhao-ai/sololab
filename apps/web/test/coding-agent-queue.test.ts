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

  it("队首处于编辑态时不越位派发后续消息，保存更新后仍按原位置顺序发出", async () => {
    const controller = createPromptQueueController();
    const calls: { sessionId: string; text: string; gate: ReturnType<typeof deferred<boolean>> }[] =
      [];
    const execute = (sessionId: string, blocks: AgentPromptInput[]) => {
      const text = blocks[0]?.type === "text" ? blocks[0].text : "";
      const gate = deferred<boolean>();
      calls.push({ sessionId, text, gate });
      return gate.promise;
    };

    const flow = controller.launch("sess-4", [{ type: "text", text: "第一轮" }], execute);
    await Promise.resolve();

    controller.enqueue({
      id: "q-1",
      sessionId: "sess-4",
      label: "第二条原文",
      prompt: [{ type: "text", text: "第二条原文" }],
    });
    controller.enqueue({
      id: "q-2",
      sessionId: "sess-4",
      label: "第三条",
      prompt: [{ type: "text", text: "第三条" }],
    });

    expect(controller.startEdit("q-1")).toBe(true);
    expect(controller.getQueue().map((q) => [q.id, q.status])).toEqual([
      ["q-1", "editing"],
      ["q-2", "waiting"],
    ]);

    // 第一轮结束时，因为队首 q-1 正在编辑中，q-2 不会越位抢发。
    calls[0]?.gate.resolve(true);
    await flow;
    expect(calls.map((c) => c.text)).toEqual(["第一轮"]);
    expect(controller.getQueue().map((q) => [q.id, q.status])).toEqual([
      ["q-1", "editing"],
      ["q-2", "waiting"],
    ]);

    // 原地保存修改后 drain：先发更新后的 q-1，再发 q-2。
    expect(
      controller.update("q-1", {
        label: "第二条已修改",
        prompt: [{ type: "text", text: "第二条已修改" }],
      }),
    ).toBe("sess-4");
    const drainPromise = controller.drain("sess-4", execute);
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["第一轮", "第二条已修改"]);

    calls[1]?.gate.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["第一轮", "第二条已修改", "第三条"]);

    calls[2]?.gate.resolve(true);
    await drainPromise;
    expect(controller.getQueue()).toEqual([]);
  });

  it("cancelEdit 准确还原编辑前的 waiting 或 failed 状态且不删除消息", async () => {
    const controller = createPromptQueueController();
    controller.enqueue({
      id: "q-wait",
      sessionId: "sess-5",
      label: "等待项",
      prompt: [{ type: "text", text: "等待项" }],
    });
    expect(controller.startEdit("q-wait")).toBe(true);
    expect(controller.cancelEdit("q-wait")).toBe("sess-5");
    expect(controller.getQueue().map((q) => [q.id, q.status])).toEqual([["q-wait", "waiting"]]);

    // 验证 failed 项进入编辑后取消，会还原为 failed 而不是 waiting。
    controller.enqueue({
      id: "q-fail",
      sessionId: "sess-5b",
      label: "会失败的项",
      prompt: [{ type: "text", text: "会失败的项" }],
    });
    await expect(
      controller.drain("sess-5b", async () => {
        throw new Error("boom");
      }),
    ).resolves.toBeUndefined();
    expect(controller.getQueue().find((q) => q.id === "q-fail")?.status).toBe("failed");

    expect(controller.startEdit("q-fail")).toBe(true);
    expect(controller.getQueue().find((q) => q.id === "q-fail")?.status).toBe("editing");
    expect(controller.cancelEdit("q-fail")).toBe("sess-5b");
    expect(controller.getQueue().find((q) => q.id === "q-fail")?.status).toBe("failed");
  });

  it("steerQueued 将已有排队消息置顶并打断当前轮优先发送（支持不带与自带编辑补丁）", async () => {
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

    const flow = controller.launch("sess-6", [{ type: "text", text: "首轮" }], execute);
    await Promise.resolve();

    controller.enqueue({
      id: "q-a",
      sessionId: "sess-6",
      label: "A",
      prompt: [{ type: "text", text: "A" }],
    });
    controller.enqueue({
      id: "q-b",
      sessionId: "sess-6",
      label: "B 原文",
      prompt: [{ type: "text", text: "B 原文" }],
    });
    controller.enqueue({
      id: "q-c",
      sessionId: "sess-6",
      label: "C",
      prompt: [{ type: "text", text: "C" }],
    });

    // 把编辑后的 q-b 置顶插话，原队伍里不得出现重复 q-b。
    expect(controller.startEdit("q-b")).toBe(true);
    await controller.steerQueued(
      "q-b",
      async () => {
        cancelCount += 1;
      },
      execute,
      { label: "B 紧急插话", prompt: [{ type: "text", text: "B 紧急插话" }] },
    );
    expect(cancelCount).toBe(1);
    expect(controller.getQueue().map((q) => [q.id, q.priority, q.label])).toEqual([
      ["q-b", "steer", "B 紧急插话"],
      ["q-a", "queue", "A"],
      ["q-c", "queue", "C"],
    ]);

    calls[0]?.gate.reject(new Error("cancelled"));
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["首轮", "B 紧急插话"]);

    // q-b 跑的时候再把 q-c 不带补丁直接插话。
    await controller.steerQueued(
      "q-c",
      async () => {
        cancelCount += 1;
      },
      execute,
    );
    expect(cancelCount).toBe(2);
    expect(controller.getQueue().map((q) => q.id)).toEqual(["q-c", "q-b", "q-a"]);

    calls[1]?.gate.reject(new Error("cancelled"));
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["首轮", "B 紧急插话", "C"]);

    calls[2]?.gate.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["首轮", "B 紧急插话", "C", "A"]);

    calls[3]?.gate.resolve(true);
    await flow;
    expect(controller.getQueue()).toEqual([]);
  });

  it("remove 删除编辑中队首后 drain 继续派发后续消息，并拒绝删除 sending 中的消息", async () => {
    const controller = createPromptQueueController();
    const calls: { text: string; gate: ReturnType<typeof deferred<boolean>> }[] = [];
    const execute = (_sessionId: string, blocks: AgentPromptInput[]) => {
      const text = blocks[0]?.type === "text" ? blocks[0].text : "";
      const gate = deferred<boolean>();
      calls.push({ text, gate });
      return gate.promise;
    };

    controller.enqueue({
      id: "q-edit-remove",
      sessionId: "sess-7",
      label: "被删除的编辑项",
      prompt: [{ type: "text", text: "被删除的编辑项" }],
    });
    controller.enqueue({
      id: "q-next",
      sessionId: "sess-7",
      label: "下一条",
      prompt: [{ type: "text", text: "下一条" }],
    });
    controller.startEdit("q-edit-remove");

    expect(controller.remove("q-edit-remove")).toBe("sess-7");
    const drainPromise = controller.drain("sess-7", execute);
    await Promise.resolve();
    expect(calls.map((c) => c.text)).toEqual(["下一条"]);
    expect(controller.getQueue().map((q) => [q.id, q.status])).toEqual([["q-next", "sending"]]);

    // 发送中不可移除
    expect(controller.remove("q-next")).toBeNull();
    expect(controller.getQueue()).toHaveLength(1);

    calls[0]?.gate.resolve(true);
    await drainPromise;
    expect(controller.getQueue()).toEqual([]);
  });
});
