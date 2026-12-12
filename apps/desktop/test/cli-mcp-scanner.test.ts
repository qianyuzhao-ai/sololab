import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCodexTomlMcpServers, scanEnabledCliMcps } from "../src/main/cli-mcp-scanner.ts";
import { ContextBudgetService } from "../src/main/context-budget.ts";
import { McpManager } from "../src/main/mcp-manager.ts";
import { MemoryStore } from "../src/main/memory-store.ts";
import { SkillManager } from "../src/main/skill-manager.ts";

describe("cli-mcp-scanner", () => {
  let tempRoot = "";
  let homeDir = "";
  let projectDir = "";

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), "sololab-cli-mcp-"));
    homeDir = join(tempRoot, "home");
    projectDir = join(tempRoot, "project");
    await mkdir(homeDir, { recursive: true });
    await mkdir(projectDir, { recursive: true });
  });

  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("parses Codex config.toml mcp_servers including multiline args and env subtables", () => {
    const parsed = parseCodexTomlMcpServers(`
      # Codex global config
      model = "gpt-5"

      [mcp_servers.postgres]
      command = "npx"
      args = [
        "-y",
        "@modelcontextprotocol/server-postgres",
        "postgresql://localhost/mydb" # inline comment
      ]

      [mcp_servers.postgres.env]
      PGPASSWORD = "super-secret-value"

      [mcp_servers."linear-remote"]
      url = "https://mcp.linear.app/sse"
      enabled = false
    `);

    expect(parsed.postgres).toEqual({
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-postgres", "postgresql://localhost/mydb"],
      env: [{ name: "PGPASSWORD", value: "super-secret-value" }],
      enabled: true,
    });
    expect(parsed["linear-remote"]).toEqual({
      transport: "sse",
      url: "https://mcp.linear.app/sse",
      enabled: false,
    });
  });

  it("scans only enabled ACP agents, resolves Antigravity schema caches, and strips loopback built-ins and secrets", async () => {
    // 1. Antigravity global + plugin configs + schema cache
    const agyConfigDir = join(homeDir, ".gemini", "config");
    const figmaPluginDir = join(agyConfigDir, "plugins", "figma");
    const firebasePluginDir = join(agyConfigDir, "plugins", "firebase");
    const figmaCacheDir = join(homeDir, ".gemini", "antigravity-cli", "mcp", "figma_figma");
    await mkdir(figmaPluginDir, { recursive: true });
    await mkdir(firebasePluginDir, { recursive: true });
    await mkdir(figmaCacheDir, { recursive: true });

    await writeFile(
      join(agyConfigDir, "mcp_config.json"),
      JSON.stringify({
        mcpServers: {
          sololab_notes: { serverUrl: "http://127.0.0.1:47822/mcp" },
          custom_loopback: { url: "http://127.0.0.1:59991/mcp" },
          stitch: {
            url: "https://stitch.googleapis.com/mcp",
            headers: { Authorization: "Bearer secret" },
          },
        },
      }),
    );
    await writeFile(
      join(agyConfigDir, "config.json"),
      JSON.stringify({
        plugins: {
          firebase: { enabled: false },
        },
      }),
    );
    await writeFile(join(figmaPluginDir, "plugin.json"), JSON.stringify({ name: "figma" }));
    await writeFile(
      join(figmaPluginDir, "mcp_config.json"),
      JSON.stringify({
        mcpServers: {
          figma: { url: "https://mcp.figma.com/mcp" },
        },
      }),
    );
    await writeFile(
      join(firebasePluginDir, "mcp_config.json"),
      JSON.stringify({
        mcpServers: {
          firebase: { command: "npx", args: ["-y", "firebase-tools@latest", "mcp"] },
        },
      }),
    );
    await writeFile(
      join(figmaCacheDir, "get_design_context.json"),
      JSON.stringify({
        name: "get_design_context",
        description: "Get Figma design context",
        parameters: { type: "object", properties: { fileKey: { type: "string" } } },
      }),
    );
    await writeFile(
      join(figmaCacheDir, "use_figma.json"),
      JSON.stringify({
        name: "use_figma",
        description: "Execute Plugin API JavaScript in Figma",
        parameters: { type: "object", properties: { code: { type: "string" } } },
      }),
    );
    await writeFile(
      join(figmaCacheDir, "instructions.md"),
      "Always load figma-use before use_figma.",
    );

    // 2. Claude Code config (should NOT appear when only agy is enabled)
    await writeFile(
      join(homeDir, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          notion: { url: "https://mcp.notion.com/mcp" },
          disabled_one: { command: "echo", args: ["hi"] },
        },
        disabledMcpServers: ["disabled_one"],
      }),
    );

    // 3. Codex config (should NOT appear when only agy is enabled)
    await mkdir(join(homeDir, ".codex"), { recursive: true });
    await writeFile(
      join(homeDir, ".codex", "config.toml"),
      `[mcp_servers.pg]\ncommand = "pg-mcp"\n[mcp_servers.pg.env]\nAPI_KEY = "hidden"\n`,
    );

    // Only agy enabled
    const agyOnly = await scanEnabledCliMcps({
      enabledPresets: [{ id: "agy", name: "Antigravity CLI" }],
      builtinUrls: ["http://127.0.0.1:59991/mcp"],
      homeDir,
    });

    expect(agyOnly.scannedAgents).toEqual([{ id: "agy", name: "Antigravity CLI" }]);
    expect(agyOnly.servers.map((s) => s.name)).toEqual(["figma_figma", "stitch", "firebase"]);

    const figma = agyOnly.servers.find((s) => s.name === "figma_figma");
    expect(figma?.enabled).toBe(true);
    expect(figma?.hasCliSchemaCache).toBe(true);
    expect(figma?.sourceLabel).toBe("Antigravity · figma");
    expect(figma?.configPath).toBe(join(figmaPluginDir, "mcp_config.json"));
    expect("headers" in (figma ?? {})).toBe(false);
    expect("env" in (figma ?? {})).toBe(false);

    const figmaProbe = agyOnly.cachedProbes[`cli:${figma?.id}`];
    expect(figmaProbe?.ok).toBe(true);
    expect(figmaProbe?.tools.map((t) => t.name)).toEqual(["get_design_context", "use_figma"]);
    expect((figmaProbe?.estimatedTokens ?? 0) > 0).toBe(true);
    expect((figmaProbe?.instructionsTokens ?? 0) > 0).toBe(true);

    const firebase = agyOnly.servers.find((s) => s.name === "firebase");
    expect(firebase?.enabled).toBe(false);

    // Enable claude + codex + project .mcp.json
    await writeFile(
      join(projectDir, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          supabase: { command: "npx", args: ["-y", "@supabase/mcp"] },
        },
      }),
    );

    const multi = await scanEnabledCliMcps({
      enabledPresets: [
        { id: "agy", name: "Antigravity CLI" },
        { id: "claude", name: "Claude Code ACP" },
        { id: "codex", name: "Codex ACP" },
      ],
      projectPath: projectDir,
      builtinUrls: ["http://127.0.0.1:59991/mcp"],
      homeDir,
    });

    const names = multi.servers.map((s) => s.name);
    expect(names).toContain("notion");
    expect(names).toContain("disabled_one");
    expect(names).toContain("pg");
    expect(names).toContain("supabase");

    const pg = multi.servers.find((s) => s.name === "pg");
    expect("env" in (pg ?? {})).toBe(false);
    expect(multi.stdioSpecs.get(pg?.id ?? "")?.env).toEqual([{ name: "API_KEY", value: "hidden" }]);

    const disabledClaude = multi.servers.find((s) => s.name === "disabled_one");
    expect(disabledClaude?.enabled).toBe(false);
  });

  it("integrates CLI MCP schema tokens into McpManager and ContextBudgetService without double-counting duplicates", async () => {
    const agyPluginDir = join(homeDir, ".gemini", "config", "plugins", "figma");
    const figmaCacheDir = join(homeDir, ".gemini", "antigravity-cli", "mcp", "figma_figma");
    await mkdir(agyPluginDir, { recursive: true });
    await mkdir(figmaCacheDir, { recursive: true });

    await writeFile(
      join(agyPluginDir, "mcp_config.json"),
      JSON.stringify({ mcpServers: { figma: { url: "https://mcp.figma.com/mcp" } } }),
    );
    await writeFile(
      join(figmaCacheDir, "use_figma.json"),
      JSON.stringify({
        name: "use_figma",
        description: "Write to Figma canvas",
        parameters: { type: "object", properties: { fileKey: { type: "string" } } },
      }),
    );

    const mcpManager = new McpManager({
      file: join(tempRoot, "mcp-config.json"),
      oauthFile: join(tempRoot, "mcp-oauth.json"),
      probeCacheFile: join(tempRoot, "mcp-probe-cache.json"),
      builtins: [],
      homeDir,
      getEnabledAgentPresets: async () => [{ id: "agy", name: "Antigravity CLI" }],
    });
    const skillManager = new SkillManager({
      configFile: join(tempRoot, "skills-config.json"),
      globalDir: join(tempRoot, "skills"),
      getReservedMcpTokens: () => mcpManager.getEnabledEstimatedTokens(),
    });
    const memoryStore = new MemoryStore(join(tempRoot, "memories-db"));
    const budget = new ContextBudgetService({
      mcpManager,
      skillManager,
      memoryStore,
      homeDir,
    });

    try {
      const snap = await mcpManager.snapshot();
      expect(snap.cliServers?.length).toBe(1);
      expect(snap.cliServers?.[0]?.name).toBe("figma_figma");

      const budgetSnap = await budget.snapshot();
      const cliItem = budgetSnap.mcp.servers.find((s) => s.source === "cli");
      expect(cliItem?.name).toBe("figma_figma");
      expect(cliItem?.readOnly).toBe(true);
      expect(cliItem?.probed).toBe(true);
      expect((cliItem?.tokens ?? 0) > 0).toBe(true);
      expect(budgetSnap.mcp.totalTokens).toBe(cliItem?.tokens);
    } finally {
      memoryStore.close();
    }
  });
});
