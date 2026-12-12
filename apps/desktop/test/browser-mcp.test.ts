import { createServer, request as httpRequest } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserMcp } from "../src/main/browser-mcp.ts";
import {
  type BrowserMcpController,
  type BrowserTabInfo,
  formatConsoleEntries,
  formatNetworkEntries,
  formatSnapshotText,
  parseKeyCombo,
  shouldSurfaceNetworkError,
} from "../src/main/browser-page-scripts.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function createFakeController() {
  let tabs: BrowserTabInfo[] = [];

  const controller: BrowserMcpController = {
    listTabs: vi.fn(() => tabs),
    openTab: vi.fn(async ({ url }) => {
      const tab: BrowserTabInfo = {
        id: "tab-1",
        url,
        title: "示例页面",
        loading: false,
        visible: true,
        active: true,
        errorCount: 0,
      };
      tabs = [tab];
      return tab;
    }),
    selectTab: vi.fn(async (tabId) => {
      const found = tabs.find((item) => item.id === tabId);
      if (!found) throw new Error(`找不到标签页 ${tabId}`);
      tabs = tabs.map((item) => ({ ...item, active: item.id === tabId }));
      return { ...found, active: true };
    }),
    closeTab: vi.fn(async (tabId) => {
      const id = tabId ?? tabs[0]?.id ?? "tab-1";
      tabs = tabs.filter((item) => item.id !== id);
      return { closedTabId: id };
    }),
    navigateTab: vi.fn(async ({ tabId, url, action }) => {
      const id = tabId ?? "tab-1";
      return {
        id,
        url: url ?? `https://example.com/${action ?? "reload"}`,
        title: "导航后页面",
        loading: false,
        visible: true,
        active: true,
        errorCount: 0,
      };
    }),
    snapshot: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      title: "示例页面",
      viewport: { width: 1280, height: 800, scrollX: 0, scrollY: 120, scrollHeight: 2400 },
      elements: [
        {
          ref: "e1",
          tag: "input",
          type: "password",
          label: "密码",
          value: "•••",
          inViewport: true,
        },
        {
          ref: "e2",
          tag: "button",
          label: "登录",
          inViewport: true,
        },
      ],
      truncatedElements: 0,
      text: "欢迎使用 SoloLab",
      truncatedText: false,
    })),
    screenshot: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      title: "示例页面",
      mimeType: "image/jpeg" as const,
      dataBase64: Buffer.from("fake-jpeg").toString("base64"),
      width: 800,
      height: 600,
    })),
    click: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com/done",
      title: "提交成功",
      clicked: { x: 100, y: 200, tag: "button", text: "登录" },
    })),
    hover: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      title: "示例页面",
      hovered: { x: 100, y: 200, tag: "button", text: "登录" },
    })),
    resizeViewport: vi.fn(async ({ width, height, colorScheme }) => ({
      tabId: "tab-1",
      url: "https://example.com",
      mode: "emulated" as const,
      width: width ?? 390,
      height: height ?? 844,
      scale: 0.85,
      mobile: true,
      colorScheme: colorScheme ?? ("dark" as const),
      reducedMotion: "auto" as const,
    })),
    typeText: vi.fn(async ({ text, submit }) => ({
      tabId: "tab-1",
      url: "https://example.com",
      title: "示例页面",
      target: "input",
      length: text.length,
      submitted: Boolean(submit),
    })),
    pressKey: vi.fn(async ({ key }) => ({ tabId: "tab-1", key })),
    scroll: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      x: 0,
      y: 500,
      scrollWidth: 1280,
      scrollHeight: 2400,
      clientWidth: 1280,
      clientHeight: 800,
    })),
    waitFor: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      title: "加载完成",
      satisfied: true,
      elapsedMs: 120,
    })),
    readConsole: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      entries: [
        {
          level: "error" as const,
          message: "Uncaught ReferenceError: foo is not defined",
          source: "app.js",
          line: 12,
          pageUrl: "https://example.com",
          at: 1000,
        },
      ],
      totalCount: 1,
    })),
    readNetwork: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      entries: [
        {
          method: "POST",
          url: "https://example.com/api/login",
          resourceType: "xhr",
          status: 500,
          failed: true,
          durationMs: 36,
          pageUrl: "https://example.com",
          at: 1050,
        },
      ],
      totalCount: 1,
    })),
    evaluate: vi.fn(async () => ({
      tabId: "tab-1",
      url: "https://example.com",
      result: '"示例页面"',
      truncated: false,
    })),
  };

  return { controller };
}

async function connect(controller?: BrowserMcpController, preferredPort = 0) {
  const fake = controller ?? createFakeController().controller;
  const mcp = new BrowserMcp(() => fake);
  const url = await mcp.start(preferredPort);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  cleanups.push(async () => {
    await client.close();
    await mcp.stop();
  });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    const content = res.content as Array<
      { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
    >;
    const text = content
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    return { content, text, isError: res.isError === true };
  };
  return { controller: fake, client, call, url, mcp };
}

describe("内置浏览器页面脚本工具", () => {
  it("准确解析单键、特殊键和组合键", () => {
    expect(parseKeyCombo("Enter")).toEqual({ keyCode: "Return", modifiers: [], char: "\r" });
    expect(parseKeyCombo("Meta+k")).toEqual({ keyCode: "k", modifiers: ["meta"] });
    expect(parseKeyCombo("Cmd+Shift+P")).toEqual({
      keyCode: "P",
      modifiers: ["meta", "shift"],
    });
    expect(parseKeyCombo("Ctrl+ArrowDown")).toEqual({
      keyCode: "Down",
      modifiers: ["control"],
    });
    expect(parseKeyCombo("a")).toEqual({ keyCode: "a", modifiers: [], char: "a" });
    expect(() => parseKeyCombo("")).toThrow("不能为空");
    expect(() => parseKeyCombo("Meta")).toThrow("缺少主按键");
  });

  it("能格式化快照和控制台消息", () => {
    const snapText = formatSnapshotText({
      tabId: "t1",
      url: "http://127.0.0.1:5173",
      title: "本地预览",
      viewport: { width: 1280, height: 800, scrollX: 0, scrollY: 0, scrollHeight: 1600 },
      elements: [
        { ref: "e1", tag: "button", label: "提交", inViewport: true },
        {
          ref: "e2",
          tag: "input",
          type: "password",
          label: "口令",
          value: "•••",
          inViewport: false,
        },
      ],
      truncatedElements: 1,
      text: "主体正文",
      truncatedText: false,
    });
    expect(snapText).toContain("[e1] <button>");
    expect(snapText).toContain("[e2] <input> (type=password, 视口外)");
    expect(snapText).toContain("•••");
    expect(snapText).toContain("另有 1 个未列出");

    const consoleText = formatConsoleEntries(
      "t1",
      "http://127.0.0.1:5173",
      [
        {
          level: "error",
          message: "Failed to fetch",
          source: "main.ts",
          line: 9,
          pageUrl: "http://127.0.0.1:5173",
          at: 1,
        },
      ],
      3,
    );
    expect(consoleText).toContain("最近 1/3 条控制台消息");
    expect(consoleText).toContain("[error] Failed to fetch (main.ts:9)");

    expect(
      shouldSurfaceNetworkError({
        url: "http://localhost:3000/favicon.ico",
        resourceType: "image",
        status: 404,
      }),
    ).toBe(false);
    expect(
      shouldSurfaceNetworkError({
        url: "http://localhost:3000/api/user",
        resourceType: "xhr",
        errorText: "net::ERR_ABORTED",
      }),
    ).toBe(false);
    expect(
      shouldSurfaceNetworkError({
        url: "http://localhost:3000/api/user",
        resourceType: "xhr",
        status: 500,
      }),
    ).toBe(true);

    const netText = formatNetworkEntries(
      "t1",
      "http://localhost:3000",
      [
        {
          method: "GET",
          url: "http://localhost:3000/api/user",
          resourceType: "xhr",
          status: 500,
          failed: true,
          durationMs: 25,
          pageUrl: "http://localhost:3000",
          at: 2,
        },
      ],
      1,
    );
    expect(netText).toContain("✗ [500] GET http://localhost:3000/api/user (xhr, 25ms)");
  });
});

describe("内置浏览器的 MCP 服务", () => {
  it("暴露完整 17 个工具，支持打开、快照、截图、悬停、视口切换、交互与控制台/网络调试", async () => {
    const { controller, client, call } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "browser_click",
      "browser_close_tab",
      "browser_console",
      "browser_evaluate",
      "browser_hover",
      "browser_list_tabs",
      "browser_navigate",
      "browser_network",
      "browser_open",
      "browser_press_key",
      "browser_resize",
      "browser_screenshot",
      "browser_scroll",
      "browser_select_tab",
      "browser_snapshot",
      "browser_type",
      "browser_wait",
    ]);

    const empty = await call("browser_list_tabs");
    expect(empty.isError).toBe(false);
    expect(empty.text).toContain("没有打开");

    const opened = await call("browser_open", { url: "https://example.com" });
    expect(opened.isError).toBe(false);
    expect(opened.text).toContain("tab-1");
    expect(controller.openTab).toHaveBeenCalledWith({
      url: "https://example.com",
      waitUntil: undefined,
      timeoutMs: undefined,
    });

    const listed = await call("browser_list_tabs");
    expect(listed.text).toContain("示例页面");

    const selected = await call("browser_select_tab", { tab_id: "tab-1" });
    expect(selected.isError).toBe(false);
    expect(selected.text).toContain("已切换到标签页 tab-1");

    const missing = await call("browser_select_tab", { tab_id: "missing-tab" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("找不到标签页 missing-tab");

    const navigated = await call("browser_navigate", { action: "reload" });
    expect(navigated.isError).toBe(false);
    expect(navigated.text).toContain("已导航至");

    const snap = await call("browser_snapshot");
    expect(snap.isError).toBe(false);
    expect(snap.text).toContain("[e1]");
    expect(snap.text).toContain("•••");

    const shot = await call("browser_screenshot", { format: "jpeg", quality: 80, max_width: 1024 });
    expect(shot.isError).toBe(false);
    const imgBlock = shot.content.find((item) => item.type === "image");
    expect(imgBlock).toEqual({
      type: "image",
      mimeType: "image/jpeg",
      data: Buffer.from("fake-jpeg").toString("base64"),
    });

    const clicked = await call("browser_click", { ref: "e2" });
    expect(clicked.isError).toBe(false);
    expect(clicked.text).toContain("已点击");

    const hovered = await call("browser_hover", { ref: "e2" });
    expect(hovered.isError).toBe(false);
    expect(hovered.text).toContain("已悬停在");

    const resized = await call("browser_resize", { preset: "mobile", color_scheme: "dark" });
    expect(resized.isError).toBe(false);
    expect(resized.text).toContain("390x844");
    expect(resized.text).toContain("主题=dark");

    const typed = await call("browser_type", { ref: "e1", text: "hello", submit: true });
    expect(typed.isError).toBe(false);
    expect(typed.text).toContain("已按回车提交");

    const key = await call("browser_press_key", { key: "Escape" });
    expect(key.isError).toBe(false);
    expect(key.text).toContain("Escape");

    const scrolled = await call("browser_scroll", { direction: "down" });
    expect(scrolled.isError).toBe(false);
    expect(scrolled.text).toContain("已滚动至 (0, 500)");

    const waited = await call("browser_wait", { text: "欢迎" });
    expect(waited.isError).toBe(false);
    expect(waited.text).toContain("等待完成");

    const consoleRes = await call("browser_console", { level: "error" });
    expect(consoleRes.isError).toBe(false);
    expect(consoleRes.text).toContain("Uncaught ReferenceError");

    const networkRes = await call("browser_network", { only_errors: true, resource_type: "fetch" });
    expect(networkRes.isError).toBe(false);
    expect(networkRes.text).toContain("[500] POST https://example.com/api/login");

    const evalRes = await call("browser_evaluate", { expression: "document.title" });
    expect(evalRes.isError).toBe(false);
    expect(evalRes.text).toContain("示例页面");

    const closed = await call("browser_close_tab", { tab_id: "tab-1" });
    expect(closed.isError).toBe(false);
    expect(closed.text).toContain("已关闭标签页 tab-1");
  });

  it("拒绝带 Origin 头、非本机 Host、错误路径与非 POST 请求，并在端口占用时自动回退", async () => {
    const blocker = createServer().listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => blocker.once("listening", () => resolve()));
    const occupiedPort = (blocker.address() as { port: number }).port;
    cleanups.push(() => new Promise<void>((resolve) => blocker.close(() => resolve())));

    const { url } = await connect(undefined, occupiedPort);
    expect(new URL(url).port).not.toBe(String(occupiedPort));

    const withOrigin = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://example.com" },
      body: "{}",
    });
    expect(withOrigin.status).toBe(403);

    const badMethod = await fetch(url, { method: "GET" });
    expect(badMethod.status).toBe(405);

    const badPath = await fetch(new URL("/other", url), { method: "POST", body: "{}" });
    expect(badPath.status).toBe(404);

    const wrongHostStatus = await new Promise<number>((resolve, reject) => {
      const target = new URL(url);
      const req = httpRequest(
        {
          hostname: target.hostname,
          port: target.port,
          path: target.pathname,
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "evil.example:80",
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(wrongHostStatus).toBe(403);
  });
});
