import { describe, expect, it } from "vitest";
import {
  type CanvasSaveEvent,
  runSerializedCanvasSave,
  subscribeCanvasSaved,
  waitForCanvasSaves,
} from "./canvas-sync.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

describe("canvas-sync", () => {
  it("同张画布的并发保存串行执行，失败后不影响后续排队", async () => {
    const order: string[] = [];
    const events: CanvasSaveEvent[] = [];
    const off = subscribeCanvasSaved((event) => events.push(event));

    const first = deferred<string>();
    const second = deferred<string>();
    const third = deferred<string>();

    const p1 = runSerializedCanvasSave("canvas-1", "tab-a", () => {
      order.push("start-1");
      return first.promise;
    });
    const p2 = runSerializedCanvasSave("canvas-1", "tab-b", () => {
      order.push("start-2");
      return second.promise;
    });
    const p3 = runSerializedCanvasSave("canvas-1", "tab-c", () => {
      order.push("start-3");
      return third.promise;
    });

    await flushMicrotasks();
    expect(order).toEqual(["start-1"]);

    let waited = false;
    const waitPromise = waitForCanvasSaves("canvas-1").then(() => {
      waited = true;
    });

    first.resolve("saved-1");
    expect(await p1).toBe("saved-1");
    expect(events).toEqual([{ canvasId: "canvas-1", sourceId: "tab-a" }]);

    await flushMicrotasks();
    expect(order).toEqual(["start-1", "start-2"]);
    expect(waited).toBe(false);

    second.reject(new Error("save failed"));
    await expect(p2).rejects.toThrow("save failed");

    await flushMicrotasks();
    expect(order).toEqual(["start-1", "start-2", "start-3"]);

    third.resolve("saved-3");
    expect(await p3).toBe("saved-3");
    await waitPromise;
    expect(waited).toBe(true);
    expect(events).toEqual([
      { canvasId: "canvas-1", sourceId: "tab-a" },
      { canvasId: "canvas-1", sourceId: "tab-c" },
    ]);

    off();
  });

  it("不同画布互不阻塞，且可正确取消订阅", async () => {
    const events: CanvasSaveEvent[] = [];
    const off = subscribeCanvasSaved((event) => events.push(event));

    const slow = deferred<void>();
    const pSlow = runSerializedCanvasSave("canvas-slow", "tab-1", () => slow.promise);
    await runSerializedCanvasSave("canvas-fast", "tab-2", async () => "ok");

    expect(events).toEqual([{ canvasId: "canvas-fast", sourceId: "tab-2" }]);

    off();
    slow.resolve();
    await pSlow;
    expect(events).toEqual([{ canvasId: "canvas-fast", sourceId: "tab-2" }]);
  });
});
