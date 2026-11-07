import { DatabaseSync } from "node:sqlite";
import type { LocalCall, LocalServer } from "@sololab/protocol";
import { expect, it, vi } from "vitest";
import { LocalBridge } from "../src/local-mcp/bridge.ts";
import { LocalMcpStore } from "../src/local-mcp/store.ts";
import type { Sql } from "../src/providers/store.ts";

const message: LocalCall = {
  type: "local.call",
  callId: crypto.randomUUID(),
  serverId: crypto.randomUUID(),
  revision: crypto.randomUUID(),
  agentName: "管家",
  tool: "write",
  args: {},
  confirm: true,
};

it("仅接受目标 Mac 的确认和结果", async () => {
  const bridge = new LocalBridge();
  const send = vi.fn();
  const result = bridge.call("mac", send, message);
  expect(send).toHaveBeenCalledWith(message);
  bridge.confirm("other", message.callId, false);
  bridge.result("mac", { type: "local.result", callId: message.callId, result: "too soon" });
  bridge.confirm("mac", message.callId, true);
  bridge.result("other", { type: "local.result", callId: message.callId, result: "spoofed" });
  bridge.result("mac", { type: "local.result", callId: message.callId, result: "written" });
  await expect(result).resolves.toEqual({ ok: true, result: "written" });
});

it("拒绝、断线和超时都会结束等待", async () => {
  vi.useFakeTimers();
  try {
    const bridge = new LocalBridge(60, 300);
    const send = vi.fn();
    let result = bridge.call("mac", send, message);
    bridge.confirm("mac", message.callId, false);
    await expect(result).resolves.toMatchObject({ error: "用户拒绝了这次调用" });
    result = bridge.call("mac", send, message);
    bridge.disconnect("mac");
    await expect(result).resolves.toMatchObject({ error: "运行这个工具的 Mac 不在线" });
    result = bridge.call("mac", send, message);
    await vi.advanceTimersByTimeAsync(300);
    await expect(result).resolves.toMatchObject({ error: "等待 Mac 确认超时" });
    result = bridge.call("mac", send, message);
    await vi.advanceTimersByTimeAsync(299);
    bridge.confirm("mac", message.callId, true);
    await vi.advanceTimersByTimeAsync(60);
    await expect(result).resolves.toMatchObject({ error: "本机 MCP 调用超时" });
    expect(send).toHaveBeenLastCalledWith({ type: "local.cancel", callId: message.callId });
  } finally {
    vi.useRealTimers();
  }
});

it("按设备和 agent 隔离配置，删除设备条目会清理授权", () => {
  const db = new DatabaseSync(":memory:");
  const sql = ((parts: TemplateStringsArray, ...values: unknown[]) =>
    db.prepare(parts.join("?")).all(...(values as never[]))) as Sql;
  const store = new LocalMcpStore(sql);
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  for (const deviceId of [a, b])
    store.register({ type: "device.hello", platform: "macos", deviceId, name: "Mac" }, 6);
  const server: LocalServer = {
    id: message.serverId,
    revision: message.revision,
    name: "测试",
    command: "node",
    args: [],
    envNames: ["TOKEN"],
    enabled: true,
    tools: [],
  };
  store.publish(a, [server]);
  expect(() => store.publish(b, [server])).toThrow("另一台设备");
  store.setGrants("agent", [server.id]);
  expect(store.targets("agent")[0]?.deviceId).toBe(a);
  expect(store.targets("other")).toEqual([]);
  expect(store.list()[0]).not.toHaveProperty("command");
  store.publish(a, []);
  expect(store.idsFor("agent")).toEqual([]);
});
