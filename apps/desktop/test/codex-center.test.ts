import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CenterEvent, ServerRequest } from "@sololab/codex-protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodexCenter } from "../src/main/codex-center.ts";
import { EventBatcher } from "../src/main/event-batcher.ts";
import { ThreadOrigins } from "../src/main/thread-origins.ts";

const fakeServer = join(import.meta.dirname, "fixtures", "fake-app-server.mjs");
const centers: CodexCenter[] = [];

function makeCenter(options: { restartDelaysMs?: number[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sololab-center-"));
  const originsFile = join(dir, "origins.json");
  let launches = 0;
  const center = new CodexCenter({
    launch: async () => {
      launches += 1;
      return { bin: process.execPath, args: [fakeServer] };
    },
    clientInfo: { name: "test", title: "Test", version: "0" },
    origins: new ThreadOrigins(originsFile),
    restartDelaysMs: options.restartDelaysMs ?? [10, 10],
  });
  centers.push(center);
  const events: CenterEvent[] = [];
  center.subscribe((event) => events.push(event));
  return { center, events, originsFile, launches: () => launches };
}

async function until(check: () => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("等太久了");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

afterEach(async () => {
  await Promise.all(centers.splice(0).map((center) => center.shutdown()));
});

describe("CodexCenter", () => {
  it("握手、转发请求和通知，记下会话发起方", async () => {
    const { center, events, originsFile } = makeCenter();
    await expect(center.ready()).resolves.toEqual({ userAgent: "fake/1.0" });
    // 并发 ready 共用同一次启动。
    await Promise.all([center.ready(), center.ready()]);

    await expect(center.request("thread/start", {})).resolves.toEqual({ thread: { id: "t1" } });
    expect(events).toContainEqual({
      kind: "notification",
      notification: { method: "thread/started", params: { thread: { id: "t1" } } },
    });
    expect(JSON.parse(readFileSync(originsFile, "utf8")).t1.origin).toBe("user");

    await center.request("thread/start", {}, "agent");
    expect(JSON.parse(readFileSync(originsFile, "utf8")).t2.origin).toBe("agent");
  });

  it("服务端请求等人回答；后订阅的也能收到补发", async () => {
    const { center, events } = makeCenter();
    await center.ready();
    const result = center.request("test/approve", {});
    await until(() => events.some((event) => event.kind === "serverRequest"));

    // 页面刷新：新的订阅方马上收到还没回答的审批。
    const late: CenterEvent[] = [];
    center.subscribe((event) => late.push(event));
    const replayed = late.find((event) => event.kind === "serverRequest");
    expect(replayed).toBeDefined();
    const request = (replayed as { request: ServerRequest }).request;

    center.respond(request.id, { result: { decision: "accept" } });
    await expect(result).resolves.toEqual({ decision: "accept" });
    // 回答过的不再补发。
    const after: CenterEvent[] = [];
    center.subscribe((event) => after.push(event));
    expect(after).toEqual([]);
  });

  it("app-server 崩了：报断开，没回的请求报错，然后自动重启", async () => {
    const { center, events, launches } = makeCenter();
    await center.ready();
    const pending = center.request("test/approve", {});
    await until(() => events.some((event) => event.kind === "serverRequest"));
    void center.request("test/crash", {}).catch(() => {});
    await expect(pending).rejects.toThrow();
    await until(() => events.some((event) => event.kind === "ready"));
    expect(events.some((event) => event.kind === "closed")).toBe(true);
    expect(launches()).toBe(2);
    await expect(center.request("thread/start", {})).resolves.toEqual({ thread: { id: "t1" } });
  });

  it("连续崩溃超过次数就不再自动重启", async () => {
    const { center, events, launches } = makeCenter({ restartDelaysMs: [10] });
    await center.ready();
    void center.request("test/crash", {}).catch(() => {});
    await until(() => events.some((event) => event.kind === "ready"));
    void center.request("test/crash", {}).catch(() => {});
    await until(() => events.filter((event) => event.kind === "closed").length === 2);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(launches()).toBe(2);
  });

  it("主动重启不算崩溃，不触发自动重启", async () => {
    const { center, events, launches } = makeCenter();
    await center.ready();
    await center.restart();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(launches()).toBe(2);
    expect(events.filter((event) => event.kind === "ready")).toEqual([]);
  });
});

describe("EventBatcher", () => {
  it("通知攒一帧再发；别的事件马上发，并带上之前攒的", () => {
    vi.useFakeTimers();
    try {
      const sent: CenterEvent[][] = [];
      const batcher = new EventBatcher((events) => sent.push(events));
      const delta = { kind: "notification", notification: { method: "a" } } as never;
      batcher.push(delta);
      batcher.push(delta);
      expect(sent).toEqual([]);
      vi.advanceTimersByTime(16);
      expect(sent).toEqual([[delta, delta]]);

      batcher.push(delta);
      batcher.push({ kind: "closed", reason: "x" });
      expect(sent[1]).toEqual([delta, { kind: "closed", reason: "x" }]);
      vi.advanceTimersByTime(100);
      expect(sent).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
