import { existsSync, mkdtempSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { type BuiltinMcpEntry, McpManager } from "../src/main/mcp-manager.ts";
import { NotesMcp } from "../src/main/notes-mcp.ts";
import { NotesStore } from "../src/main/notes-store.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function createFakeBuiltin(options: { failStart?: boolean } = {}) {
  let url: string | undefined;
  return {
    get url() {
      return url;
    },
    async start(preferredPort: number) {
      if (options.failStart) throw new Error("模拟端口监听失败");
      url = `http://127.0.0.1:${preferredPort}/mcp`;
      return url;
    },
    async stop() {
      url = undefined;
    },
  };
}

function makeManager(dir: string, builtins?: BuiltinMcpEntry[]) {
  const defaultBuiltins: BuiltinMcpEntry[] = builtins ?? [
    { id: "sololab_notes", preferredPort: 47822, server: createFakeBuiltin() },
    { id: "sololab_memory", preferredPort: 47824, server: createFakeBuiltin() },
    { id: "sololab_canvas", preferredPort: 47826, server: createFakeBuiltin() },
    { id: "sololab_browser", preferredPort: 47828, server: createFakeBuiltin() },
  ];
  return new McpManager({
    file: join(dir, "mcp-config.json"),
    builtins: defaultBuiltins,
    builtinProbeTimeoutMs: 3000,
    externalProbeTimeoutMs: 5000,
  });
}

async function startCustomHttpMcp(): Promise<{ url: string; lastAuth?: () => string | undefined }> {
  let lastAuthHeader: string | undefined;
  const http: Server = createServer(async (req, res) => {
    lastAuthHeader =
      typeof req.headers.authorization === "string" ? req.headers.authorization : undefined;
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));

    const server = new McpServer({ name: "ext-http-mock", version: "1.2.3" });
    server.registerTool(
      "ping_external",
      {
        title: "Ping",
        description: "外部 HTTP MCP 连通性测试工具",
        inputSchema: { msg: z.string().optional() },
      },
      async (args) => ({ content: [{ type: "text", text: `pong:${args.msg ?? ""}` }] }),
    );
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  });

  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const port = (http.address() as AddressInfo).port;
  cleanups.push(async () => {
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  });
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    lastAuth: () => lastAuthHeader,
  };
}

describe("McpManager", () => {
  it("默认启动全部 4 个内置 MCP，支持实时关闭、重启并持久化状态", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-mcp-mgr-builtin-"));
    const manager = makeManager(dir);

    await manager.startEnabledBuiltins();
    const initial = await manager.snapshot();
    expect(initial.builtins.map((b) => [b.id, b.enabled, b.running])).toEqual([
      ["sololab_notes", true, true],
      ["sololab_memory", true, true],
      ["sololab_canvas", true, true],
      ["sololab_browser", true, true],
    ]);

    const afterDisable = await manager.setBuiltinEnabled("sololab_browser", false);
    const browserDisabled = afterDisable.builtins.find((b) => b.id === "sololab_browser");
    expect(browserDisabled).toMatchObject({ enabled: false, running: false, url: null });
    expect(await manager.getBuiltinUrl("sololab_browser")).toBeUndefined();

    // 重新实例化的 manager 读取持久化配置后，不会拉起已停用的 sololab_browser
    const reloaded = makeManager(dir);
    await reloaded.startEnabledBuiltins();
    const reloadedSnap = await reloaded.snapshot();
    expect(reloadedSnap.builtins.find((b) => b.id === "sololab_browser")).toMatchObject({
      enabled: false,
      running: false,
    });

    const afterEnable = await reloaded.setBuiltinEnabled("sololab_browser", true);
    expect(afterEnable.builtins.find((b) => b.id === "sololab_browser")).toMatchObject({
      enabled: true,
      running: true,
      url: "http://127.0.0.1:47828/mcp",
    });
  });

  it("单个内置 MCP 启动失败时不阻断其他内置服务并记录错误信息", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-mcp-mgr-fail-"));
    const manager = makeManager(dir, [
      { id: "sololab_notes", preferredPort: 47822, server: createFakeBuiltin() },
      {
        id: "sololab_memory",
        preferredPort: 47824,
        server: createFakeBuiltin({ failStart: true }),
      },
      { id: "sololab_canvas", preferredPort: 47826, server: createFakeBuiltin() },
      { id: "sololab_browser", preferredPort: 47828, server: createFakeBuiltin() },
    ]);

    await manager.startEnabledBuiltins();
    const snap = await manager.snapshot();
    expect(snap.builtins.find((b) => b.id === "sololab_notes")?.running).toBe(true);
    expect(snap.builtins.find((b) => b.id === "sololab_memory")).toMatchObject({
      enabled: true,
      running: false,
      url: null,
      error: "模拟端口监听失败",
    });
  });

  it("支持外部 MCP 增删改查、启停、合法性校验、批量导入和 ACP 结构转换", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-mcp-mgr-ext-"));
    const manager = makeManager(dir);
    await manager.startEnabledBuiltins();

    // 非法名称或保留名被拒绝
    await expect(
      manager.addExternal({ name: "sololab_notes", transport: "stdio", command: "node" }),
    ).rejects.toThrow("保留名称");
    await expect(
      manager.addExternal({ name: "bad name!", transport: "stdio", command: "node" }),
    ).rejects.toThrow("名称");
    await expect(
      manager.addExternal({ name: "bad-url", transport: "http", url: "ftp://example.com" }),
    ).rejects.toThrow("http");

    const stdioAdded = await manager.addExternal({
      name: "github",
      description: "GitHub MCP",
      transport: "stdio",
      command: process.execPath,
      args: ["-e", "console.log('ok')"],
      env: [{ name: "GITHUB_TOKEN", value: "tok_123" }],
    });
    const httpAdded = await manager.addExternal({
      name: "remote-docs",
      transport: "http",
      url: "https://docs.example.com/mcp",
      headers: [{ name: "Authorization", value: "Bearer abc" }],
    });

    // 重名大小写不敏感拦截
    await expect(
      manager.addExternal({ name: "GitHub", transport: "stdio", command: "node" }),
    ).rejects.toThrow("已存在");

    // ACP McpServer 转换：stdio 不得包含 type 字段，http/sse 包含 type
    const acpServers = await manager.getEnabledExternalAcpServers();
    expect(acpServers).toEqual([
      {
        name: "github",
        command: process.execPath,
        args: ["-e", "console.log('ok')"],
        env: [{ name: "GITHUB_TOKEN", value: "tok_123" }],
      },
      {
        type: "http",
        name: "remote-docs",
        url: "https://docs.example.com/mcp",
        headers: [{ name: "Authorization", value: "Bearer abc" }],
      },
    ]);
    expect(acpServers[0] && "type" in acpServers[0]).toBe(false);

    // 停用 remote-docs 后，仅保留 github
    await manager.setExternalEnabled(httpAdded.id, false);
    const afterToggle = await manager.getEnabledExternalAcpServers();
    expect(afterToggle.map((s) => s.name)).toEqual(["github"]);

    // 更新 github
    const updated = await manager.updateExternal(stdioAdded.id, {
      name: "github-enterprise",
      transport: "sse",
      url: "https://ghe.example.com/sse",
      headers: [],
    });
    expect(updated).toMatchObject({
      id: stdioAdded.id,
      name: "github-enterprise",
      transport: "sse",
      enabled: true,
    });

    // 批量导入：重名和无效配置跳过，有效条目成功导入
    const importRes = await manager.importExternals([
      { name: "github-enterprise", transport: "http", url: "https://dup.example.com/mcp" },
      { name: "sololab_canvas", transport: "http", url: "https://reserved.example.com/mcp" },
      { name: "linear", transport: "http", url: "https://mcp.linear.app/mcp" },
    ]);
    expect(importRes.added.map((item) => item.name)).toEqual(["linear"]);
    expect(importRes.skipped).toHaveLength(2);

    const statuses = await manager.getEnabledExternalStatuses();
    expect(statuses).toEqual([
      {
        name: "github-enterprise",
        running: true,
        url: "https://ghe.example.com/sse",
        source: "external",
        transport: "sse",
      },
      {
        name: "linear",
        running: true,
        url: "https://mcp.linear.app/mcp",
        source: "external",
        transport: "http",
      },
    ]);

    await manager.removeExternal(updated.id);
    const finalSnap = await manager.snapshot();
    expect(finalSnap.externals.map((e) => e.name)).toEqual(["remote-docs", "linear"]);
  });

  it("可真实探测内置 NotesMcp、外部 HTTP MCP 与外部 stdio MCP 的工具列表", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-mcp-mgr-probe-"));
    const notesStore = new NotesStore(join(dir, "notes"));
    const notesMcp = new NotesMcp(() => notesStore);
    cleanups.push(async () => {
      await notesMcp.stop();
      notesStore.close();
    });

    const manager = new McpManager({
      file: join(dir, "mcp-config.json"),
      builtins: [
        { id: "sololab_notes", preferredPort: 0, server: notesMcp },
        { id: "sololab_memory", preferredPort: 47824, server: createFakeBuiltin() },
        { id: "sololab_canvas", preferredPort: 47826, server: createFakeBuiltin() },
        { id: "sololab_browser", preferredPort: 47828, server: createFakeBuiltin() },
      ],
      builtinProbeTimeoutMs: 5000,
      externalProbeTimeoutMs: 5000,
    });

    await manager.startEnabledBuiltins();
    const notesProbe = await manager.probeBuiltin("sololab_notes");
    expect(notesProbe.ok).toBe(true);
    expect(notesProbe.tools.map((t) => t.name)).toContain("notes_list");
    expect(notesProbe.tools).toHaveLength(10);

    // 探测真实外部 HTTP MCP 并校验自定义请求头透传
    const remote = await startCustomHttpMcp();
    const httpProbe = await manager.probeInput({
      name: "ext-http",
      transport: "http",
      url: remote.url,
      headers: [{ name: "Authorization", value: "Bearer secret-token" }],
    });
    expect(httpProbe.ok).toBe(true);
    expect(httpProbe.serverInfo?.name).toBe("ext-http-mock");
    expect(httpProbe.tools.map((t) => t.name)).toEqual(["ping_external"]);
    expect(remote.lastAuth?.()).toBe("Bearer secret-token");

    // 探测真实外部 stdio MCP 子进程
    const stdioScript = join(dir, "fake-stdio-mcp.mjs");
    await writeFile(
      stdioScript,
      [
        'import { createInterface } from "node:readline";',
        "createInterface({ input: process.stdin }).on('line', (line) => {",
        "  if (!line.trim()) return;",
        "  const msg = JSON.parse(line);",
        "  if (msg.method === 'initialize') {",
        "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'stdio-mock', version: '0.1.0' } } }) + '\\n');",
        "  } else if (msg.method === 'tools/list') {",
        "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'hello_stdio', description: '来自 stdio 测试桩', inputSchema: { type: 'object', properties: {} } }] } }) + '\\n');",
        "  }",
        "});",
      ].join("\n"),
      "utf8",
    );

    const stdioServer = await manager.addExternal({
      name: "stdio-mock",
      transport: "stdio",
      command: process.execPath,
      args: [stdioScript],
      env: [],
    });
    const stdioProbe = await manager.probeExternal(stdioServer.id);
    expect(stdioProbe).toMatchObject({ ok: true });
    expect(stdioProbe.serverInfo?.name).toBe("stdio-mock");
    expect(stdioProbe.tools).toEqual([
      {
        name: "hello_stdio",
        description: "来自 stdio 测试桩",
        estimatedTokens: expect.any(Number),
      },
    ]);
    expect(stdioProbe.tools[0]?.estimatedTokens).toBeGreaterThan(0);
    expect(stdioProbe.estimatedTokens).toBeGreaterThan(0);
  });

  it("支持远程 HTTP MCP 的 OAuth 2.1 浏览器授权、令牌持久化、ACP 自动注入与清除授权", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-mcp-mgr-oauth-"));
    const activeToken = "oauth-access-token-1";
    const issuedCode = "oauth-auth-code-123";
    const registeredClientId = "dyn-client-1";
    let serverOrigin = "";

    const oauthServer: Server = createServer(async (req, res) => {
      const reqUrl = new URL(req.url ?? "/", serverOrigin);

      if (req.method === "GET" && reqUrl.pathname === "/.well-known/oauth-protected-resource") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            resource: `${serverOrigin}/mcp`,
            authorization_servers: [serverOrigin],
            scopes_supported: ["mcp:read"],
          }),
        );
        return;
      }

      if (req.method === "GET" && reqUrl.pathname === "/.well-known/oauth-authorization-server") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            issuer: serverOrigin,
            authorization_endpoint: `${serverOrigin}/authorize`,
            token_endpoint: `${serverOrigin}/token`,
            registration_endpoint: `${serverOrigin}/register`,
            response_types_supported: ["code"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: ["none"],
          }),
        );
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/register") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          redirect_uris?: string[];
        };
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            client_id: registeredClientId,
            redirect_uris: body.redirect_uris ?? [],
            token_endpoint_auth_method: "none",
          }),
        );
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/token") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const params = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const grantType = params.get("grant_type");
        if (grantType === "authorization_code" && params.get("code") === issuedCode) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              access_token: activeToken,
              token_type: "Bearer",
              expires_in: 3600,
              refresh_token: "oauth-refresh-token-1",
              scope: "mcp:read",
            }),
          );
          return;
        }
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_grant" }));
        return;
      }

      if (reqUrl.pathname === "/mcp") {
        if (req.headers.authorization !== `Bearer ${activeToken}`) {
          res.writeHead(401, {
            "Content-Type": "application/json",
            "WWW-Authenticate": `Bearer resource_metadata="${serverOrigin}/.well-known/oauth-protected-resource"`,
          });
          res.end(JSON.stringify({ error: "Unauthorized" }));
          return;
        }
        if (req.method !== "POST") {
          res.writeHead(405).end();
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const server = new McpServer({ name: "figma-oauth-mock", version: "1.0.0" });
        server.registerTool(
          "get_design_context",
          { description: "读取 Figma 设计稿上下文" },
          async () => ({ content: [{ type: "text", text: "ok" }] }),
        );
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on("close", () => {
          void transport.close();
          void server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => oauthServer.listen(0, "127.0.0.1", resolve));
    const port = (oauthServer.address() as AddressInfo).port;
    serverOrigin = `http://127.0.0.1:${port}`;
    const mcpUrl = `${serverOrigin}/mcp`;
    cleanups.push(async () => {
      oauthServer.closeAllConnections();
      await new Promise<void>((resolve) => oauthServer.close(() => resolve()));
    });

    const openedUrls: string[] = [];
    const manager = new McpManager({
      file: join(dir, "mcp-config.json"),
      oauthFile: join(dir, "mcp-oauth.json"),
      openExternal: async (url) => {
        openedUrls.push(url);
        const parsed = new URL(url);
        const redirectUri = parsed.searchParams.get("redirect_uri");
        const state = parsed.searchParams.get("state");
        expect(redirectUri).toBeTruthy();
        expect(state).toBeTruthy();
        // 模拟用户在系统默认浏览器里点击「允许访问」后，授权服务器跳转回本地回环回调地址
        const callbackUrl = new URL(redirectUri as string);
        callbackUrl.searchParams.set("code", issuedCode);
        callbackUrl.searchParams.set("state", state as string);
        const callbackResponse = await fetch(callbackUrl);
        expect(callbackResponse.status).toBe(200);
      },
      builtins: [
        { id: "sololab_notes", preferredPort: 47822, server: createFakeBuiltin() },
        { id: "sololab_memory", preferredPort: 47824, server: createFakeBuiltin() },
        { id: "sololab_canvas", preferredPort: 47826, server: createFakeBuiltin() },
        { id: "sololab_browser", preferredPort: 47828, server: createFakeBuiltin() },
      ],
      externalProbeTimeoutMs: 5000,
      oauthTimeoutMs: 5000,
    });

    // 1. 未授权时测试连接不会弹浏览器，而是明确返回 authRequired: true
    const beforeAuth = await manager.probeInput({
      name: "Figma",
      transport: "http",
      url: mcpUrl,
      headers: [],
    });
    expect(beforeAuth.ok).toBe(false);
    expect(beforeAuth.authRequired).toBe(true);
    expect(openedUrls).toHaveLength(0);

    // 2. 点击「前往浏览器授权」后自动打开系统默认浏览器、换取令牌并拉取工具列表
    const authorizedProbe = await manager.authorizeRemote({
      transport: "http",
      url: mcpUrl,
      headers: [],
    });
    expect(openedUrls).toHaveLength(1);
    expect(authorizedProbe.ok).toBe(true);
    expect(authorizedProbe.serverInfo?.name).toBe("figma-oauth-mock");
    expect(authorizedProbe.tools.map((t) => t.name)).toEqual(["get_design_context"]);

    // 3. 保存外部 MCP 后，snapshot 带上 oauth.authorized 状态，且下发给 ACP 时自动注入 Bearer 令牌
    const saved = await manager.addExternal({
      name: "Figma",
      transport: "http",
      url: mcpUrl,
      headers: [],
    });
    const snap = await manager.snapshot();
    const figma = snap.externals.find((item) => item.id === saved.id);
    expect(figma?.transport).toBe("http");
    if (figma?.transport === "http") {
      expect(figma.oauth?.authorized).toBe(true);
    }

    const acpServers = await manager.getEnabledExternalAcpServers();
    expect(acpServers).toEqual([
      {
        type: "http",
        name: "Figma",
        url: mcpUrl,
        headers: [{ name: "Authorization", value: `Bearer ${activeToken}` }],
      },
    ]);

    // 4. 清除授权后状态归零，再次探测恢复为 authRequired: true
    await manager.revokeRemoteAuth(mcpUrl);
    const afterRevoke = await manager.probeExternal(saved.id);
    expect(afterRevoke.ok).toBe(false);
    expect(afterRevoke.authRequired).toBe(true);
  });

  it("普通不支持 OAuth 的 401 远程 MCP 不会误报 authRequired", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-mcp-mgr-plain-401-"));
    const plainServer: Server = createServer((_req, res) => {
      res.writeHead(401, { "Content-Type": "text/plain" });
      res.end("API key required");
    });
    await new Promise<void>((resolve) => plainServer.listen(0, "127.0.0.1", resolve));
    const port = (plainServer.address() as AddressInfo).port;
    cleanups.push(async () => {
      plainServer.closeAllConnections();
      await new Promise<void>((resolve) => plainServer.close(() => resolve()));
    });

    const manager = makeManager(dir);
    const probe = await manager.probeInput({
      name: "plain-api",
      transport: "http",
      url: `http://127.0.0.1:${port}/mcp`,
      headers: [],
    });
    expect(probe.ok).toBe(false);
    expect(probe.authRequired).toBeUndefined();
  });

  it("持久化缓存 MCP 探测与 Token 估算，修改参数或删除服务时自动失效", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-mcp-probe-cache-"));
    let serverOrigin = "";
    const mockHttp: Server = createServer(async (req, res) => {
      if (req.method !== "POST") {
        res.writeHead(405).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));

      const server = new McpServer(
        { name: "cached-http-mock", version: "1.0.0" },
        { instructions: "SECRET_INSTRUCTIONS_SHOULD_NOT_BE_CACHED" },
      );
      server.registerTool(
        "search_docs",
        {
          title: "Search Docs",
          description: "按关键词检索内部文档并返回匹配片段。",
          inputSchema: { query: z.string().describe("检索词"), limit: z.number().optional() },
        },
        async () => ({ content: [{ type: "text", text: "ok" }] }),
      );
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    });

    await new Promise<void>((resolve) => mockHttp.listen(0, "127.0.0.1", resolve));
    const port = (mockHttp.address() as AddressInfo).port;
    serverOrigin = `http://127.0.0.1:${port}/mcp`;
    cleanups.push(async () => {
      mockHttp.closeAllConnections();
      await new Promise<void>((resolve) => mockHttp.close(() => resolve()));
    });

    const notesStore = new NotesStore(join(dir, "notes"));
    cleanups.push(async () => notesStore.close());
    const notesMcp = new NotesMcp(() => notesStore);
    const manager = makeManager(dir, [
      { id: "sololab_notes", preferredPort: 0, server: notesMcp },
      { id: "sololab_memory", preferredPort: 47824, server: createFakeBuiltin() },
      { id: "sololab_canvas", preferredPort: 47826, server: createFakeBuiltin() },
      { id: "sololab_browser", preferredPort: 47828, server: createFakeBuiltin() },
    ]);
    await manager.startEnabledBuiltins();

    const builtinProbe = await manager.probeBuiltin("sololab_notes");
    expect(builtinProbe.ok).toBe(true);
    expect(builtinProbe.estimatedTokens).toBeGreaterThan(0);

    const ext = await manager.addExternal({
      name: "docs",
      transport: "http",
      url: serverOrigin,
      headers: [],
    });
    const extProbe = await manager.probeExternal(ext.id);
    expect(extProbe.ok).toBe(true);
    expect(extProbe.instructionsTokens).toBeGreaterThan(0);
    expect(extProbe.estimatedTokens).toBeGreaterThan(0);

    const cacheFile = join(dir, "mcp-probe-cache.json");
    expect(existsSync(cacheFile)).toBe(true);
    const cacheRaw = await readFile(cacheFile, "utf8");
    // 落盘缓存只保存 instructionsTokens 与工具列表，不写入原始 instructions 正文
    expect(cacheRaw).not.toContain("SECRET_INSTRUCTIONS_SHOULD_NOT_BE_CACHED");

    // 重新实例化 manager 时可直接从 snapshot().cachedProbes 读回缓存
    const reloaded = makeManager(dir);
    const snap = await reloaded.snapshot();
    expect(snap.cachedProbes?.sololab_notes?.tools).toHaveLength(10);
    expect(snap.cachedProbes?.[`ext:${ext.id}`]?.estimatedTokens).toBe(extProbe.estimatedTokens);
    expect(snap.cachedProbes?.[`ext:${ext.id}`]?.instructionsTokens).toBe(
      extProbe.instructionsTokens,
    );

    // 仅改名称和描述时保留探测缓存
    await reloaded.updateExternal(ext.id, {
      name: "docs-renamed",
      description: "仅更新描述",
      transport: "http",
      url: serverOrigin,
      headers: [],
    });
    expect((await reloaded.snapshot()).cachedProbes?.[`ext:${ext.id}`]).toBeDefined();

    // 修改连接参数（URL）时自动清理对应缓存
    await reloaded.updateExternal(ext.id, {
      name: "docs-renamed",
      transport: "http",
      url: `${serverOrigin}?v=2`,
      headers: [],
    });
    expect((await reloaded.snapshot()).cachedProbes?.[`ext:${ext.id}`]).toBeUndefined();

    // 重新探测后删除外部服务时同步移除缓存条目
    const reProbed = await reloaded.probeExternal(ext.id);
    expect(reProbed.ok).toBe(true);
    expect((await reloaded.snapshot()).cachedProbes?.[`ext:${ext.id}`]).toBeDefined();
    await reloaded.removeExternal(ext.id);
    expect((await reloaded.snapshot()).cachedProbes?.[`ext:${ext.id}`]).toBeUndefined();
  });
});
