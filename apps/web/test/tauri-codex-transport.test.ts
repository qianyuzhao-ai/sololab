import { CodexClient } from "@sololab/codex-protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TauriCodexTransport } from "../src/lib/coding/tauri-transport.ts";

const { invoke, listen, events } = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
  events: new Map<string, (event: { payload: string }) => void>(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));

function emit(name: string, payload: string) {
  events.get(`codex://${name}`)?.({ payload });
}

beforeEach(() => {
  events.clear();
  invoke.mockReset().mockResolvedValue(undefined);
  listen.mockReset().mockImplementation(async (name: string, listener) => {
    events.set(name, listener);
    return () => events.delete(name);
  });
});

describe("Tauri Codex transport", () => {
  it("subscribes before launch and preserves handshake/request order", async () => {
    const methods: string[] = [];
    invoke.mockImplementation(async (command, args) => {
      if (command === "codex_start") expect(events.size).toBe(2);
      if (command !== "codex_send") return;
      const { id, method } = JSON.parse(args.message);
      methods.push(method);
      if (id) emit("message", JSON.stringify({ id, result: { ok: true } }));
    });
    const transport = await TauriCodexTransport.start();
    const client = new CodexClient(transport);
    await client.initialize({ name: "sololab", title: "SoloLab", version: "0.0.0" });
    await expect(client.request("account/read", { refreshToken: false })).resolves.toEqual({
      ok: true,
    });
    expect(methods).toEqual(["initialize", "initialized", "account/read"]);
    await transport.stop();
    expect(events.size).toBe(0);
    expect(client.closed).toBe(true);
  });

  it("rejects pending requests when the native process exits", async () => {
    const transport = await TauriCodexTransport.start();
    const client = new CodexClient(transport);
    const request = client.request("account/read", { refreshToken: false });
    emit("closed", "Codex 已退出");
    await expect(request).rejects.toThrow("Codex 已退出");
    expect(events.size).toBe(0);
  });

  it("propagates invoke errors and stops the process after a failed write", async () => {
    const transport = await TauriCodexTransport.start();
    const client = new CodexClient(transport);
    invoke.mockRejectedValueOnce("写入 Codex 失败");
    await expect(client.request("account/read", { refreshToken: false })).rejects.toThrow(
      "写入 Codex 失败",
    );
    expect(invoke).toHaveBeenCalledWith("codex_stop");
    expect(events.size).toBe(0);
  });

  it("removes event listeners when native startup fails", async () => {
    invoke.mockRejectedValueOnce("Codex 还没下载");
    await expect(TauriCodexTransport.start()).rejects.toBe("Codex 还没下载");
    expect(events.size).toBe(0);
  });
});
