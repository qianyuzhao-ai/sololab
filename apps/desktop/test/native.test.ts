import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import type { TerminalEvent } from "../src/shared/api.ts";

// browser.ts 引用了 electron；测试只用到它不碰 electron 的几个函数。
vi.mock("electron", () => ({}));
const { parseUrl, portOpen } = await import("../src/main/browser.ts");
const { openWith, openWithApps, reveal } = await import("../src/main/files.ts");
const { Terminals } = await import("../src/main/terminal.ts");

async function until(check: () => boolean, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("等太久了");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("终端", () => {
  it("开 shell、写入、读到输出，退出时报退出码", async () => {
    const terminals = new Terminals();
    const events: TerminalEvent[] = [];
    terminals.start("t1", tmpdir(), 80, 24, (event) => events.push(event));
    const output = () =>
      events.map((event) => (event.type === "output" ? event.data : "")).join("");
    terminals.write("t1", "echo sololab-$((40+2))\r");
    await until(() => output().includes("sololab-42"));
    terminals.resize("t1", 100, 30);
    terminals.write("t1", new TextEncoder().encode("exit 3\r"));
    await until(() => events.some((event) => event.type === "closed"));
    expect(events.at(-1)).toEqual({ type: "closed", code: 3 });
    expect(() => terminals.write("t1", "x")).toThrow("已关闭");
  });

  it("检查参数；stop 以后不再报事件；stopAll 以后不能再开", async () => {
    const terminals = new Terminals();
    expect(() => terminals.start("../x", tmpdir(), 80, 24, () => {})).toThrow("id 无效");
    expect(() => terminals.start("a", "relative/dir", 80, 24, () => {})).toThrow("目录");
    expect(() => terminals.start("a", tmpdir(), 0, 24, () => {})).toThrow("尺寸");

    const events: TerminalEvent[] = [];
    terminals.start("a", tmpdir(), 80, 24, (event) => events.push(event));
    expect(() => terminals.start("a", tmpdir(), 80, 24, () => {})).toThrow("已经存在");
    terminals.stop("a");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(events.some((event) => event.type === "closed")).toBe(false);
    terminals.stopAll();
    expect(() => terminals.start("b", tmpdir(), 80, 24, () => {})).toThrow("正在退出");
  });
});

describe("内置浏览器的小工具", () => {
  it("只认 http 和 https", () => {
    expect(parseUrl("http://localhost:5173")).toBe("http://localhost:5173/");
    expect(() => parseUrl("file:///etc/passwd")).toThrow("http");
    expect(() => parseUrl("javascript:alert(1)")).toThrow("http");
    expect(() => parseUrl("不是网址")).toThrow("无效");
  });

  it("端口有没有服务在听", async () => {
    const server = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as { port: number };
    expect(await portOpen(port)).toBe(true);
    await new Promise((resolve) => server.close(resolve));
    expect(await portOpen(port)).toBe(false);
    expect(await portOpen(70000)).toBe(false);
  });
});

describe("文件操作", () => {
  it("只列本机装了的应用；不在列表里的应用、不存在的文件都拒绝", async () => {
    expect(Array.isArray(openWithApps())).toBe(true);
    expect(() => openWith(tmpdir(), "Terminal")).toThrow("不支持");
    expect(() => openWith("relative", null)).toThrow("不存在");
    expect(() => reveal("/没有这个文件")).toThrow("不存在");
  });
});
