/**
 * 内置浏览器的本机 HTTP MCP 服务：把 Coding 工作台右侧栏里的 WebContentsView 暴露给 ACP Agent。
 *
 * - 只听本机 `127.0.0.1`，拒绝带 Origin 头或非本机 Host 的请求；
 * - 每个请求独立建一份无状态 McpServer，SoloLab 重启后 Agent 不用重新配；
 * - 共享用户右侧栏内置浏览器的 persist:browser 分区，登录态、cookie 和当前打开的标签页都一致。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  type BrowserMcpController,
  type BrowserScreenshotResult,
  formatConsoleEntries,
  formatNetworkEntries,
  formatSnapshotText,
} from "./browser-page-scripts.ts";

/** 这个服务挂载给 ACP Agent 时的名字。 */
export const BROWSER_MCP_NAME = "sololab_browser";

const MCP_PATH = "/mcp";
const MAX_BODY_BYTES = 8 * 1024 * 1024;

const PREFIX = "SoloLab 内置浏览器（SoloLab browser，用户右侧栏里的内置浏览器，共享登录态）：";

const INSTRUCTIONS = `这是用户在 SoloLab Coding 工作台右侧栏里的内置浏览器（基于 Electron WebContentsView，保留 persist:browser 登录状态）。

建议配合方式：
- 先调 browser_list_tabs 看已有标签页；没有想看的页面时调 browser_open 打开网址（会自动在右侧栏展开）。
- 看页面结构与交互元素优先用 browser_snapshot：它会返回页面文本以及每个可见可交互元素的编号（[e1]、[e2]…，自动穿透开放 Shadow DOM 与同源 iframe）；确认视觉排版、样式或图像内容时再调 browser_screenshot。
- 点击、悬停、输入或滚动时优先传 browser_snapshot 返回的 ref（如 "e3"）；需要验证响应式断点（如 320 / 390 / 768 / 1280）或网页浅色/深色主题时调 browser_resize。
- 页面出问题或接口报错时，先调 browser_console 查看控制台报错、调 browser_network 查看失败的 HTTP 请求，再用 browser_evaluate 读取需要进一步检查的 DOM 或状态。`;

type ToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

type ToolResult = { content: ToolContent[]; isError?: boolean };

async function result(run: () => Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: await run() }] };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text }], isError: true };
  }
}

async function imageResult(run: () => Promise<BrowserScreenshotResult>): Promise<ToolResult> {
  try {
    const shot = await run();
    return {
      content: [
        {
          type: "text",
          text: `已截取标签页 ${shot.tabId}（${shot.title || "无标题"}，${shot.url}，${shot.width}x${shot.height}）`,
        },
        {
          type: "image",
          data: shot.dataBase64,
          mimeType: shot.mimeType,
        },
      ],
    };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text }], isError: true };
  }
}

const tabIdSchema = z
  .string()
  .optional()
  .describe("标签页 id，来自 browser_list_tabs 或 browser_open；不传则操作当前活跃标签页");

const waitUntilSchema = z
  .enum(["load", "domcontentloaded", "none"])
  .optional()
  .describe("等待加载完成策略：load（默认）、domcontentloaded 或 none");

function buildServer(getController: () => BrowserMcpController): McpServer {
  const server = new McpServer(
    { name: "sololab-browser", title: "SoloLab 内置浏览器", version: "1" },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "browser_list_tabs",
    {
      title: "列出浏览器标签页",
      description: `${PREFIX}列出当前所有已打开的浏览器标签页（id、标题、网址、加载状态、报错数量）。`,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    () =>
      result(async () => {
        const tabs = await getController().listTabs();
        if (tabs.length === 0) return "（当前没有打开的内置浏览器标签页）";
        return tabs
          .map((tab) => {
            const flags = [
              tab.active ? "当前活跃" : "",
              tab.visible ? "正在展示" : "后台",
              tab.loading ? "加载中" : "",
              tab.errorCount > 0 ? `${tab.errorCount} 个报错` : "",
            ]
              .filter(Boolean)
              .join("，");
            return `- ${tab.title || "未命名页面"} (id: ${tab.id}，${tab.url || "空"}，${flags})`;
          })
          .join("\n");
      }),
  );

  server.registerTool(
    "browser_open",
    {
      title: "打开网页",
      description: `${PREFIX}新建一个内置浏览器标签页并访问 http/https 网址（会在右侧栏自动打开）。`,
      inputSchema: {
        url: z.string().describe("要打开的完整 http 或 https 网址"),
        wait_until: waitUntilSchema,
        timeout_ms: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("等待加载超时毫秒数，默认 15000"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const tab = await getController().openTab({
          url: args.url,
          waitUntil: args.wait_until,
          timeoutMs: args.timeout_ms,
        });
        return `已打开标签页 ${tab.id}：${tab.title || "无标题"}（${tab.url}）${tab.loading ? " [仍在加载]" : ""}`;
      }),
  );

  server.registerTool(
    "browser_select_tab",
    {
      title: "切换标签页",
      description: `${PREFIX}按 tab_id 切换到指定标签页并在右侧栏显示。`,
      inputSchema: {
        tab_id: z.string().describe("标签页 id，来自 browser_list_tabs"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const tab = await getController().selectTab(args.tab_id);
        return `已切换到标签页 ${tab.id}：${tab.title || "无标题"}（${tab.url}）`;
      }),
  );

  server.registerTool(
    "browser_close_tab",
    {
      title: "关闭标签页",
      description: `${PREFIX}关闭指定标签页（不传 tab_id 时关闭当前活跃标签页）。`,
      inputSchema: {
        tab_id: tabIdSchema,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const closed = await getController().closeTab(args.tab_id);
        return `已关闭标签页 ${closed.closedTabId}`;
      }),
  );

  server.registerTool(
    "browser_navigate",
    {
      title: "页面导航",
      description: `${PREFIX}在当前或指定标签页跳转新网址、后退（back）、前进（forward）或刷新（reload）。若没有任何打开标签页且传了 url，会自动新建标签打开。`,
      inputSchema: {
        tab_id: tabIdSchema,
        url: z
          .string()
          .optional()
          .describe("要跳转的目标 http/https 网址（action 为 goto 或省略时使用）"),
        action: z
          .enum(["goto", "back", "forward", "reload"])
          .optional()
          .describe("导航动作：goto（有 url 时默认）、back、forward、reload（无 url 时默认）"),
        wait_until: waitUntilSchema,
        timeout_ms: z.number().int().positive().optional().describe("等待超时毫秒数，默认 15000"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const tab = await getController().navigateTab({
          tabId: args.tab_id,
          url: args.url,
          action: args.action,
          waitUntil: args.wait_until,
          timeoutMs: args.timeout_ms,
        });
        return `已导航至 ${tab.url}（标题：${tab.title || "无标题"}，标签页 ${tab.id}）`;
      }),
  );

  server.registerTool(
    "browser_snapshot",
    {
      title: "读取页面快照",
      description: `${PREFIX}提取页面文本与可见可交互元素列表（含 ref 编号 [e1]/[e2]…），供后续点击或输入使用；密码框内容自动脱敏。`,
      inputSchema: {
        tab_id: tabIdSchema,
        selector: z.string().optional().describe("可选 CSS 选择器，只读取某个局部容器"),
        max_elements: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("最多返回多少个交互元素，默认 120"),
        max_text_length: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("页面文本最大字符数，默认 6000"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const snap = await getController().snapshot({
          tabId: args.tab_id,
          selector: args.selector,
          maxElements: args.max_elements,
          maxTextLength: args.max_text_length,
        });
        return formatSnapshotText(snap);
      }),
  );

  server.registerTool(
    "browser_screenshot",
    {
      title: "截取页面画面",
      description: `${PREFIX}截取页面当前渲染画面并返回图片，用于检查布局、样式和视觉内容。`,
      inputSchema: {
        tab_id: tabIdSchema,
        format: z.enum(["jpeg", "png"]).optional().describe("图片格式，默认 jpeg"),
        quality: z
          .number()
          .int()
          .min(10)
          .max(100)
          .optional()
          .describe("jpeg 压缩质量 10~100，默认 82"),
        max_width: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("最大输出宽度（像素），默认 1280"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      imageResult(() =>
        getController().screenshot({
          tabId: args.tab_id,
          format: args.format,
          quality: args.quality,
          maxWidth: args.max_width,
        }),
      ),
  );

  server.registerTool(
    "browser_click",
    {
      title: "点击页面元素",
      description: `${PREFIX}通过 ref（来自 browser_snapshot）、CSS selector 或视口坐标 (x, y) 点击页面。`,
      inputSchema: {
        tab_id: tabIdSchema,
        ref: z.string().optional().describe("来自 browser_snapshot 的元素引用，如 e3"),
        selector: z.string().optional().describe("CSS 选择器"),
        x: z.number().optional().describe("视口 X 坐标（像素，与 y 成对使用）"),
        y: z.number().optional().describe("视口 Y 坐标（像素，与 x 成对使用）"),
        button: z.enum(["left", "middle", "right"]).optional().describe("鼠标按键，默认 left"),
        double_click: z.boolean().optional().describe("是否双击，默认 false"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().click({
          tabId: args.tab_id,
          ref: args.ref,
          selector: args.selector,
          x: args.x,
          y: args.y,
          button: args.button,
          doubleClick: args.double_click,
        });
        const label = res.clicked.text
          ? `「${res.clicked.text}」`
          : res.clicked.tag
            ? `<${res.clicked.tag}>`
            : "";
        return `已点击 ${label} (${res.clicked.x}, ${res.clicked.y})，当前页面：${res.url}`;
      }),
  );

  server.registerTool(
    "browser_hover",
    {
      title: "悬停页面元素",
      description: `${PREFIX}把鼠标移动到 ref（来自 browser_snapshot）、CSS selector 或视口坐标 (x, y) 上悬停，用于触发 Tooltip、下拉菜单或 :hover 悬浮样式。`,
      inputSchema: {
        tab_id: tabIdSchema,
        ref: z.string().optional().describe("来自 browser_snapshot 的元素引用，如 e3"),
        selector: z.string().optional().describe("CSS 选择器"),
        x: z.number().optional().describe("视口 X 坐标（像素，与 y 成对使用）"),
        y: z.number().optional().describe("视口 Y 坐标（像素，与 x 成对使用）"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().hover({
          tabId: args.tab_id,
          ref: args.ref,
          selector: args.selector,
          x: args.x,
          y: args.y,
        });
        const label = res.hovered.text
          ? `「${res.hovered.text}」`
          : res.hovered.tag
            ? `<${res.hovered.tag}>`
            : "";
        return `已悬停在 ${label} (${res.hovered.x}, ${res.hovered.y})，当前页面：${res.url}`;
      }),
  );

  server.registerTool(
    "browser_resize",
    {
      title: "切换视口尺寸与网页主题",
      description: `${PREFIX}切换标签页的真实 CSS 视口尺寸（支持响应式/手机/平板/桌面预设或自定义宽高，窄侧栏内自动等比缩放）及网页独立深浅色（prefers-color-scheme）、减弱动画模拟。`,
      inputSchema: {
        tab_id: tabIdSchema,
        preset: z
          .enum(["responsive", "mobile-sm", "mobile", "tablet", "desktop", "wide"])
          .optional()
          .describe(
            "预设尺寸：responsive（跟随面板）、mobile-sm（320x568）、mobile（390x844）、tablet（768x1024）、desktop（1280x800）、wide（1440x900）",
          ),
        width: z
          .number()
          .int()
          .min(200)
          .max(7680)
          .optional()
          .describe("自定义视口宽度（像素，需与 height 同时传入）"),
        height: z
          .number()
          .int()
          .min(200)
          .max(7680)
          .optional()
          .describe("自定义视口高度（像素，需与 width 同时传入）"),
        mobile: z
          .boolean()
          .optional()
          .describe("是否模拟移动端触屏与移动 UA（未传时按宽度自动推断）"),
        color_scheme: z
          .enum(["auto", "light", "dark"])
          .optional()
          .describe("独立模拟网页 prefers-color-scheme：auto、light 或 dark"),
        reduced_motion: z
          .enum(["auto", "reduce", "no-preference"])
          .optional()
          .describe("独立模拟网页 prefers-reduced-motion"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().resizeViewport({
          tabId: args.tab_id,
          preset: args.preset,
          width: args.width,
          height: args.height,
          mobile: args.mobile,
          colorScheme: args.color_scheme,
          reducedMotion: args.reduced_motion,
        });
        const extras = [
          res.mode === "emulated" ? (res.mobile ? "移动端触屏" : "桌面端") : "响应式",
          res.scale < 0.995 ? `缩放 ${Math.round(res.scale * 100)}%` : "",
          res.colorScheme !== "auto" ? `主题=${res.colorScheme}` : "",
          res.reducedMotion !== "auto" ? `动画=${res.reducedMotion}` : "",
        ]
          .filter(Boolean)
          .join("，");
        return `已调整标签页 ${res.tabId} 视口为 ${res.width}x${res.height}（${extras}）`;
      }),
  );

  server.registerTool(
    "browser_type",
    {
      title: "输入文本或选择选项",
      description: `${PREFIX}向输入框、文本域、可编辑元素或 select 下拉框填入内容（传 ref 或 selector 时默认先清空原值），可选 submit=true 按回车提交。`,
      inputSchema: {
        tab_id: tabIdSchema,
        ref: z.string().optional().describe("来自 browser_snapshot 的元素引用"),
        selector: z.string().optional().describe("CSS 选择器"),
        text: z.string().describe("要输入或选择的文本"),
        clear: z.boolean().optional().describe("是否先清空原内容（传 ref/selector 时默认 true）"),
        submit: z.boolean().optional().describe("输入完成后是否按 Enter 提交，默认 false"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().typeText({
          tabId: args.tab_id,
          ref: args.ref,
          selector: args.selector,
          text: args.text,
          clear: args.clear,
          submit: args.submit,
        });
        return `已向 <${res.target}> 写入内容（当前长度 ${res.length}${res.submitted ? "，已按回车提交" : ""}），当前页面：${res.url}`;
      }),
  );

  server.registerTool(
    "browser_press_key",
    {
      title: "发送键盘按键",
      description: `${PREFIX}向当前聚焦的页面发送按键或快捷键（例如 Enter、Escape、Tab、ArrowDown、Meta+k、Ctrl+a）。`,
      inputSchema: {
        tab_id: tabIdSchema,
        key: z.string().describe("按键或组合键名称"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().pressKey({ tabId: args.tab_id, key: args.key });
        return `已在标签页 ${res.tabId} 发送按键 ${res.key}`;
      }),
  );

  server.registerTool(
    "browser_scroll",
    {
      title: "滚动页面或容器",
      description: `${PREFIX}滚动整个页面或指定容器（支持 direction: up/down/top/bottom 或 delta_x/delta_y 像素位移）。`,
      inputSchema: {
        tab_id: tabIdSchema,
        ref: z.string().optional().describe("要滚动容器的 ref"),
        selector: z.string().optional().describe("要滚动容器的 CSS 选择器"),
        direction: z
          .enum(["up", "down", "top", "bottom"])
          .optional()
          .describe("滚动方向，未传像素位移时默认 down"),
        delta_x: z.number().optional().describe("水平相对滚动像素"),
        delta_y: z.number().optional().describe("垂直相对滚动像素"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().scroll({
          tabId: args.tab_id,
          ref: args.ref,
          selector: args.selector,
          direction: args.direction,
          deltaX: args.delta_x,
          deltaY: args.delta_y,
        });
        return `已滚动至 (${res.x}, ${res.y})，总高度 ${res.scrollHeight}，可视高度 ${res.clientHeight}`;
      }),
  );

  server.registerTool(
    "browser_wait",
    {
      title: "等待页面条件或延时",
      description: `${PREFIX}等待某个可见元素（selector）、某段文本（text）出现，或等待指定毫秒数（ms）。`,
      inputSchema: {
        tab_id: tabIdSchema,
        selector: z.string().optional().describe("等待匹配的可见元素 CSS 选择器"),
        text: z.string().optional().describe("等待页面正文里出现的文本"),
        ms: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("直接等待的毫秒数（仅在未传 selector/text 时生效，上限 15000）"),
        timeout_ms: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("条件等待超时毫秒数，默认 10000"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().waitFor({
          tabId: args.tab_id,
          selector: args.selector,
          text: args.text,
          ms: args.ms,
          timeoutMs: args.timeout_ms,
        });
        return `等待完成（耗时 ${res.elapsedMs}ms），当前页面：${res.title || "无标题"}（${res.url}）`;
      }),
  );

  server.registerTool(
    "browser_console",
    {
      title: "读取控制台日志与报错",
      description: `${PREFIX}读取标签页收集的控制台日志（info/warning/error/debug）及加载失败报错。`,
      inputSchema: {
        tab_id: tabIdSchema,
        level: z
          .enum(["all", "info", "warning", "error", "debug"])
          .optional()
          .describe("过滤级别，默认 all"),
        limit: z.number().int().positive().optional().describe("最多返回最近几条，默认 50"),
        clear: z.boolean().optional().describe("读取后是否清空日志缓存，默认 false"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().readConsole({
          tabId: args.tab_id,
          level: args.level,
          limit: args.limit,
          clear: args.clear,
        });
        return formatConsoleEntries(res.tabId, res.url, res.entries, res.totalCount);
      }),
  );

  server.registerTool(
    "browser_network",
    {
      title: "读取网络请求记录",
      description: `${PREFIX}读取标签页收集的 HTTP 网络请求与接口失败报错（状态码、耗时、资源类型与网络错误）。`,
      inputSchema: {
        tab_id: tabIdSchema,
        only_errors: z
          .boolean()
          .optional()
          .describe("是否只看失败请求（HTTP 4xx/5xx 或网络断连），默认 false"),
        resource_type: z
          .string()
          .optional()
          .describe("可选资源类型过滤，如 xhr / fetch / script / stylesheet / mainFrame"),
        limit: z.number().int().positive().optional().describe("最多返回最近几条，默认 50"),
        clear: z.boolean().optional().describe("读取后是否清空网络请求缓存，默认 false"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().readNetwork({
          tabId: args.tab_id,
          onlyErrors: args.only_errors,
          resourceType: args.resource_type,
          limit: args.limit,
          clear: args.clear,
        });
        return formatNetworkEntries(res.tabId, res.url, res.entries, res.totalCount);
      }),
  );

  server.registerTool(
    "browser_evaluate",
    {
      title: "执行页面 JavaScript",
      description: `${PREFIX}在页面主世界执行一段 JavaScript 表达式（支持 await Promise），返回序列化结果。`,
      inputSchema: {
        tab_id: tabIdSchema,
        expression: z
          .string()
          .describe("要执行的 JavaScript 表达式，例如 document.title 或 (() => { ... })()"),
        timeout_ms: z.number().int().positive().optional().describe("执行超时毫秒数，默认 10000"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: true,
      },
    },
    (args) =>
      result(async () => {
        const res = await getController().evaluate({
          tabId: args.tab_id,
          expression: args.expression,
          timeoutMs: args.timeout_ms,
        });
        return `${res.result}${res.truncated ? "\n（输出过长，已截断）" : ""}`;
      }),
  );

  return server;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error("请求体过大");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : undefined;
}

function sendJson(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

function isLocalHost(host: string | undefined, port: number | undefined): boolean {
  if (!host || !port) return false;
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

export class BrowserMcp {
  readonly #getController: () => BrowserMcpController;
  #server?: Server;
  #url?: string;

  constructor(getController: () => BrowserMcpController) {
    this.#getController = getController;
  }

  get url(): string | undefined {
    return this.#url;
  }

  /**
   * 监听本机端口，返回给 Agent 用的 MCP 地址。
   * 优先用 preferredPort，若端口被占则自动换一个空闲随机端口。
   */
  async start(preferredPort: number): Promise<string> {
    if (this.#url) return this.#url;
    const server = createServer((request, response) => {
      void this.#handle(request, response);
    });
    const listen = (port: number) =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
          server.removeListener("error", reject);
          resolve();
        });
      });

    try {
      await listen(preferredPort).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EADDRINUSE") throw error;
        return listen(0);
      });
    } catch (error) {
      server.close();
      throw error;
    }

    this.#server = server;
    const actualPort = (server.address() as AddressInfo).port;
    this.#url = `http://127.0.0.1:${actualPort}${MCP_PATH}`;
    return this.#url;
  }

  async stop(): Promise<void> {
    const server = this.#server;
    this.#server = undefined;
    this.#url = undefined;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const port = (this.#server?.address() as AddressInfo | null)?.port;
    if (request.headers.origin !== undefined || !isLocalHost(request.headers.host, port)) {
      sendJson(response, 403, "Forbidden");
      return;
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== MCP_PATH) {
      sendJson(response, 404, "Not found");
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405, { allow: "POST" });
      response.end();
      return;
    }

    let body: unknown;
    try {
      body = await readBody(request);
    } catch (error) {
      sendJson(response, 400, error instanceof Error ? error.message : "Bad request");
      return;
    }

    const mcp = buildServer(this.#getController);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    response.once("close", () => {
      void transport.close();
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(request, response, body);
    } catch (error) {
      if (!response.headersSent) {
        sendJson(response, 500, error instanceof Error ? error.message : "Internal error");
      }
    }
  }
}
