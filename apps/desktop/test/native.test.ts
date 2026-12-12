import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import type { TerminalEvent } from "../src/shared/api.ts";

// browser.ts 引用了 electron；测试只用到它不碰 electron 的几个函数。
vi.mock("electron", () => ({}));
const {
  clampZoomFactor,
  isAllowedBrowserPermission,
  isHttpUrl,
  isLoopbackUrl,
  loopbackRetryDelayMs,
  parseUrl,
  portOpen,
  shouldReloadViaLoadUrl,
  shouldRetryLoopbackLoad,
} = await import("../src/main/browser.ts");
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

  it("端口有没有服务在听（兼容 IPv4 127.0.0.1 与 IPv6 ::1）", async () => {
    const serverV4 = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => serverV4.once("listening", resolve));
    const { port: portV4 } = serverV4.address() as { port: number };
    expect(await portOpen(portV4)).toBe(true);
    await new Promise((resolve) => serverV4.close(resolve));
    expect(await portOpen(portV4)).toBe(false);

    const serverV6 = createServer().listen(0, "::1");
    await new Promise((resolve) => serverV6.once("listening", resolve));
    const { port: portV6 } = serverV6.address() as { port: number };
    expect(await portOpen(portV6)).toBe(true);
    await new Promise((resolve) => serverV6.close(resolve));
    expect(await portOpen(portV6)).toBe(false);

    expect(await portOpen(70000)).toBe(false);
  });

  it("本地开发服务启动瞬时断连时允许自动退避重试，外网与首次拒连不重试", () => {
    expect(isLoopbackUrl("http://localhost:3000/")).toBe(true);
    expect(isLoopbackUrl("http://127.0.0.1:3000/")).toBe(true);
    expect(isLoopbackUrl("http://[::1]:3000/")).toBe(true);
    expect(isLoopbackUrl("http://app.localhost:3000/")).toBe(true);
    expect(isLoopbackUrl("https://example.com/")).toBe(false);
    expect(isLoopbackUrl("不是网址")).toBe(false);

    // Next.js / Vite 冷启动时可能先断开连接报 ERR_EMPTY_RESPONSE (-324) 或 ERR_CONNECTION_RESET (-101)
    expect(shouldRetryLoopbackLoad("http://localhost:3000/", -324, 0)).toBe(true);
    expect(shouldRetryLoopbackLoad("http://localhost:3000/", -101, 0)).toBe(true);
    // 首次直接 ERR_CONNECTION_REFUSED (-102) 说明服务大概率没起，不拖延报错
    expect(shouldRetryLoopbackLoad("http://localhost:3000/", -102, 0)).toBe(false);
    // 重试期间遇到 worker 重启瞬间的 -102 允许继续重试
    expect(shouldRetryLoopbackLoad("http://localhost:3000/", -102, 1)).toBe(true);
    // 超出重试次数或非本机地址不再重试
    expect(shouldRetryLoopbackLoad("http://localhost:3000/", -324, 4)).toBe(false);
    expect(shouldRetryLoopbackLoad("https://example.com/", -324, 0)).toBe(false);

    expect(loopbackRetryDelayMs(0)).toBeGreaterThan(0);
    expect(loopbackRetryDelayMs(4)).toBeUndefined();
  });

  it("首次加载失败或停在错误页时，刷新走 loadURL 而不是空转 reload", () => {
    expect(shouldReloadViaLoadUrl("", false)).toBe(true);
    expect(shouldReloadViaLoadUrl("about:blank", false)).toBe(true);
    expect(shouldReloadViaLoadUrl("chrome-error://chromewebdata/", false)).toBe(true);
    expect(shouldReloadViaLoadUrl("http://localhost:3000/", true)).toBe(true);
    expect(shouldReloadViaLoadUrl("http://localhost:3000/", false)).toBe(false);
  });

  it("权限放行与缩放比例边界：外网只准写剪贴板，本机回环额外放行本地调试权限", () => {
    expect(isHttpUrl("https://example.com")).toBe(true);
    expect(isHttpUrl("about:blank")).toBe(false);
    expect(isHttpUrl("mailto:a@b.com")).toBe(false);
    expect(isLoopbackUrl("http://my-app.local:5173/")).toBe(true);

    expect(isAllowedBrowserPermission("clipboard-sanitized-write", "https://example.com")).toBe(
      true,
    );
    expect(isAllowedBrowserPermission("media", "https://example.com")).toBe(false);
    expect(isAllowedBrowserPermission("clipboard-read", "https://example.com")).toBe(false);
    expect(isAllowedBrowserPermission("media", "http://localhost:5173/")).toBe(true);
    expect(isAllowedBrowserPermission("clipboard-read", "http://app.localhost:3000/")).toBe(true);
    expect(isAllowedBrowserPermission("geolocation", "http://localhost:5173/")).toBe(false);

    expect(clampZoomFactor(1)).toBe(1);
    expect(clampZoomFactor(0.05)).toBe(0.25);
    expect(clampZoomFactor(9)).toBe(3);
    expect(clampZoomFactor(Number.NaN)).toBe(1);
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
