import { describe, expect, it } from "vitest";
import {
  buildExternalAppConfig,
  draftToExternalMcpInput,
  type ExternalMcpFormDraft,
  externalMcpToDraft,
  externalMcpToShareJson,
  parseMcpJsonImport,
  validateExternalMcpDraft,
} from "../src/lib/coding/mcp-plugins.ts";

describe("插件页 MCP 配置生成与外部 MCP 导入", () => {
  const sampleBuiltins = [
    { id: "sololab_notes" as const, url: "http://127.0.0.1:47821/mcp" },
    { id: "sololab_browser" as const, url: "http://127.0.0.1:47827/mcp" },
  ];

  it("按不同外部应用格式准确生成接入配置", () => {
    const generic = JSON.parse(buildExternalAppConfig("generic", sampleBuiltins));
    expect(generic).toEqual({
      mcpServers: {
        sololab_notes: { url: "http://127.0.0.1:47821/mcp" },
        sololab_browser: { url: "http://127.0.0.1:47827/mcp" },
      },
    });

    const claudeCode = buildExternalAppConfig("claude-code", sampleBuiltins);
    expect(claudeCode).toBe(
      [
        "claude mcp add --transport http sololab_notes http://127.0.0.1:47821/mcp",
        "claude mcp add --transport http sololab_browser http://127.0.0.1:47827/mcp",
      ].join("\n"),
    );

    const codex = buildExternalAppConfig("codex", sampleBuiltins);
    expect(codex).toContain('[mcp_servers.sololab_notes]\nurl = "http://127.0.0.1:47821/mcp"');
    expect(codex).toContain('[mcp_servers.sololab_browser]\nurl = "http://127.0.0.1:47827/mcp"');

    const antigravity = JSON.parse(buildExternalAppConfig("antigravity", sampleBuiltins));
    expect(antigravity.mcpServers.sololab_notes).toEqual({
      serverUrl: "http://127.0.0.1:47821/mcp",
    });

    const vscode = JSON.parse(buildExternalAppConfig("vscode", sampleBuiltins));
    expect(vscode.servers.sololab_notes).toEqual({
      type: "http",
      url: "http://127.0.0.1:47821/mcp",
    });

    const claudeDesktop = JSON.parse(buildExternalAppConfig("claude-desktop", sampleBuiltins));
    expect(claudeDesktop.mcpServers.sololab_notes).toEqual({
      command: "npx",
      args: ["-y", "mcp-remote", "http://127.0.0.1:47821/mcp"],
    });

    const piCli = buildExternalAppConfig("pi", sampleBuiltins);
    expect(piCli).toBe(
      [
        "pi mcp add sololab_notes --url http://127.0.0.1:47821/mcp",
        "pi mcp add sololab_browser --url http://127.0.0.1:47827/mcp",
      ].join("\n"),
    );
  });

  it("解析多格式标准 MCP JSON 并识别冲突与传输类型", () => {
    const parsed = parseMcpJsonImport(
      JSON.stringify({
        mcpServers: {
          github: {
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-github"],
            env: { GITHUB_TOKEN: "tok" },
          },
          antigravityRemote: {
            serverUrl: "https://example.com/sse",
            headers: { Authorization: "Bearer xyz" },
          },
          sololab_notes: {
            url: "http://127.0.0.1:47822/mcp",
          },
          existingOne: {
            url: "https://dup.example.com/mcp",
          },
        },
      }),
      ["existingOne"],
    );

    expect(parsed.error).toBeUndefined();
    expect(parsed.items).toEqual([
      {
        name: "github",
        enabled: true,
        transport: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-github"],
        env: [{ name: "GITHUB_TOKEN", value: "tok" }],
      },
      {
        name: "antigravityRemote",
        enabled: true,
        transport: "sse",
        url: "https://example.com/sse",
        headers: [{ name: "Authorization", value: "Bearer xyz" }],
      },
    ]);
    expect(parsed.warnings).toHaveLength(2);

    // 兼容 VS Code servers 结构与单对象格式
    const vscodeParsed = parseMcpJsonImport(
      JSON.stringify({
        servers: {
          docs: { type: "http", url: "https://docs.example.com/mcp", disabled: true },
        },
      }),
      [],
    );
    expect(vscodeParsed.items).toEqual([
      {
        name: "docs",
        enabled: false,
        transport: "http",
        url: "https://docs.example.com/mcp",
        headers: [],
      },
    ]);
  });

  it("正确校验外部 MCP 表单草稿并完成命令参数与 JSON 互转", () => {
    const draft: ExternalMcpFormDraft = {
      name: "my-mcp",
      description: "测试工具",
      transport: "stdio",
      commandLine: 'node "/path/with space/server.mjs" --port 3000',
      env: [{ name: "API_KEY", value: "k1" }],
      url: "",
      headers: [],
    };
    expect(validateExternalMcpDraft(draft, [])).toBeUndefined();
    expect(validateExternalMcpDraft(draft, ["MY-MCP"])).toContain("已存在");
    expect(validateExternalMcpDraft(draft, ["MY-MCP"], "my-mcp")).toBeUndefined();

    const input = draftToExternalMcpInput(draft);
    expect(input).toEqual({
      name: "my-mcp",
      description: "测试工具",
      enabled: true,
      transport: "stdio",
      command: "node",
      args: ["/path/with space/server.mjs", "--port", "3000"],
      env: [{ name: "API_KEY", value: "k1" }],
    });

    const roundTrip = externalMcpToDraft({
      id: "id-1",
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
      name: "my-mcp",
      description: "测试工具",
      enabled: true,
      transport: "stdio",
      command: "node",
      args: ["/path/with space/server.mjs", "--port", "3000"],
      env: [{ name: "API_KEY", value: "k1" }],
    });
    expect(roundTrip.commandLine).toBe('node "/path/with space/server.mjs" --port 3000');

    const shared = JSON.parse(
      externalMcpToShareJson({
        id: "id-2",
        createdAt: "2026-12-05T00:00:00.000Z",
        updatedAt: "2026-12-05T00:00:00.000Z",
        name: "docs",
        enabled: true,
        transport: "http",
        url: "https://docs.example.com/mcp",
        headers: [{ name: "Authorization", value: "Bearer 1" }],
      }),
    );
    expect(shared.mcpServers.docs).toEqual({
      type: "http",
      url: "https://docs.example.com/mcp",
      headers: { Authorization: "Bearer 1" },
    });
  });
});
