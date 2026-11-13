import { CodexClient } from "@sololab/codex-protocol";
import type { DesktopApi } from "@sololab/desktop/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ElectronCodexTransport } from "../src/lib/coding/electron-transport.ts";

// 跟 tauri-codex-transport.test.ts 是同一组场景：两种壳的传输行为要一样。
const messageListeners = new Set<(line: string) => void>();
const closedListeners = new Set<(reason: string) => void>();
const codex = {
  start: vi.fn<() => Promise<void>>(),
  send: vi.fn<(message: string) => Promise<void>>(),
  stop: vi.fn<() => Promise<void>>(),
  onMessage: (listener: (line: string) => void) => {
    messageListeners.add(listener);
    return () => messageListeners.delete(listener);
  },
  onClosed: (listener: (reason: string) => void) => {
    closedListeners.add(listener);
    return () => closedListeners.delete(listener);
  },
} as unknown as DesktopApi["codex"] & {
  start: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
};

const subscribed = () => messageListeners.size + closedListeners.size;
const emitMessage = (line: string) => {
  for (const listener of messageListeners) listener(line);
};
const emitClosed = (reason: string) => {
  for (const listener of closedListeners) listener(reason);
};

beforeEach(() => {
  messageListeners.clear();
  closedListeners.clear();
  codex.start.mockReset().mockResolvedValue(undefined);
  codex.send.mockReset().mockResolvedValue(undefined);
  codex.stop.mockReset().mockResolvedValue(undefined);
});

describe("Electron Codex transport", () => {
  it("先订阅再启动，握手和请求按顺序写入", async () => {
    const methods: string[] = [];
    codex.start.mockImplementation(async () => {
      expect(subscribed()).toBe(2);
    });
    codex.send.mockImplementation(async (message: string) => {
      const { id, method } = JSON.parse(message);
      methods.push(method);
      if (id) emitMessage(JSON.stringify({ id, result: { ok: true } }));
    });
    const transport = await ElectronCodexTransport.start(codex);
    const client = new CodexClient(transport);
    await client.initialize({ name: "sololab", title: "SoloLab", version: "0.0.0" });
    await expect(client.request("account/read", { refreshToken: false })).resolves.toEqual({
      ok: true,
    });
    expect(methods).toEqual(["initialize", "initialized", "account/read"]);
    await transport.stop();
    expect(subscribed()).toBe(0);
    expect(client.closed).toBe(true);
  });

  it("进程退出时，没回的请求都报错", async () => {
    const transport = await ElectronCodexTransport.start(codex);
    const client = new CodexClient(transport);
    const request = client.request("account/read", { refreshToken: false });
    emitClosed("Codex 已退出");
    await expect(request).rejects.toThrow("Codex 已退出");
    expect(subscribed()).toBe(0);
  });

  it("写入失败时报错并停掉进程", async () => {
    const transport = await ElectronCodexTransport.start(codex);
    const client = new CodexClient(transport);
    codex.send.mockRejectedValueOnce(new Error("写入 Codex 失败"));
    await expect(client.request("account/read", { refreshToken: false })).rejects.toThrow(
      "写入 Codex 失败",
    );
    expect(codex.stop).toHaveBeenCalled();
    expect(subscribed()).toBe(0);
  });

  it("启动失败时取消订阅", async () => {
    codex.start.mockRejectedValueOnce(new Error("Codex 还没下载"));
    await expect(ElectronCodexTransport.start(codex)).rejects.toThrow("Codex 还没下载");
    expect(subscribed()).toBe(0);
  });
});
