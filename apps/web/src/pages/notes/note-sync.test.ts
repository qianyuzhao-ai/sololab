import { describe, expect, it } from "vitest";
import {
  type NoteSaveEvent,
  runSerializedNoteSave,
  subscribeNoteSaved,
  waitForNoteSaves,
} from "./note-sync.ts";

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

describe("note-sync", () => {
  it("同篇笔记的并发保存按调用顺序串行执行，并只对成功的保存通知订阅者", async () => {
    const order: string[] = [];
    const events: NoteSaveEvent[] = [];
    const off = subscribeNoteSaved((event) => events.push(event));

    const first = deferred<string>();
    const second = deferred<string>();
    const third = deferred<string>();

    const p1 = runSerializedNoteSave("page-1", "tab-a", () => {
      order.push("start-1");
      return first.promise;
    });
    const p2 = runSerializedNoteSave("page-1", "tab-b", () => {
      order.push("start-2");
      return second.promise;
    });
    const p3 = runSerializedNoteSave("page-1", "tab-c", () => {
      order.push("start-3");
      return third.promise;
    });

    await flushMicrotasks();
    expect(order).toEqual(["start-1"]);

    let waited = false;
    const waitPromise = waitForNoteSaves("page-1").then(() => {
      waited = true;
    });

    first.resolve("ok-1");
    expect(await p1).toBe("ok-1");
    expect(events).toEqual([{ pageId: "page-1", sourceId: "tab-a" }]);

    await flushMicrotasks();
    expect(order).toEqual(["start-1", "start-2"]);
    expect(waited).toBe(false);

    second.reject(new Error("disk error"));
    await expect(p2).rejects.toThrow("disk error");
    expect(events).toEqual([{ pageId: "page-1", sourceId: "tab-a" }]);

    await flushMicrotasks();
    expect(order).toEqual(["start-1", "start-2", "start-3"]);

    third.resolve("ok-3");
    expect(await p3).toBe("ok-3");
    await waitPromise;
    expect(waited).toBe(true);
    expect(events).toEqual([
      { pageId: "page-1", sourceId: "tab-a" },
      { pageId: "page-1", sourceId: "tab-c" },
    ]);

    off();
  });

  it("不同笔记之间互不阻塞，退订后不再收到通知", async () => {
    const events: NoteSaveEvent[] = [];
    const off = subscribeNoteSaved((event) => events.push(event));

    const slow = deferred<void>();
    const pSlow = runSerializedNoteSave("page-slow", "tab-1", () => slow.promise);
    const fastDone = await runSerializedNoteSave("page-fast", "tab-2", async () => "fast");

    expect(fastDone).toBe("fast");
    expect(events).toEqual([{ pageId: "page-fast", sourceId: "tab-2" }]);

    off();
    slow.resolve();
    await pSlow;
    expect(events).toEqual([{ pageId: "page-fast", sourceId: "tab-2" }]);
  });
});
