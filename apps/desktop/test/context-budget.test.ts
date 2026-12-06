import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { ContextBudgetService } from "../src/main/context-budget.ts";
import { McpManager } from "../src/main/mcp-manager.ts";
import { MemoryStore } from "../src/main/memory-store.ts";
import { SkillManager } from "../src/main/skill-manager.ts";
import {
  EXTENSIONS_CONTEXT_BUDGET_TOKENS,
  RULES_CONTEXT_BUDGET_TOKENS,
  TOTAL_CONTEXT_BUDGET_TOKENS,
} from "../src/shared/context-budget.ts";
import {
  inspectPinnedMemoryPrompt,
  MAX_PINNED_CONTEXT_TOKENS,
  type MemoryItem,
} from "../src/shared/memory.ts";
import {
  formatSkillsPrompt,
  inspectSkillsPrompt,
  MAX_SKILLS_AND_MCP_BUDGET_TOKENS,
  type SkillEntry,
} from "../src/shared/skills.ts";
import { estimateMcpToolTokens, estimateTokens } from "../src/shared/token-estimate.ts";

const tempDirs: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

function makeTempDir(prefix = "sololab-ctx-budget-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function createFakeBuiltin() {
  let url: string | undefined;
  return {
    get url() {
      return url;
    },
    async start(preferredPort: number) {
      url = `http://127.0.0.1:${preferredPort}/mcp`;
      return url;
    },
    async stop() {
      url = undefined;
    },
  };
}

describe("token-estimate 与 prompt inspection 纯函数", () => {
  it("estimateTokens 与 estimateMcpToolTokens 对中英文及 Schema 单调增长", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("a")).toBeGreaterThanOrEqual(1);

    const english = estimateTokens("hello world");
    const longerEnglish = estimateTokens("hello world, this is a longer sentence for estimation.");
    expect(longerEnglish).toBeGreaterThan(english);

    const chinese = estimateTokens("这是一段用于校验中文分词估算权重的规则说明文本。");
    expect(chinese).toBeGreaterThan(10);

    const simpleTool = estimateMcpToolTokens({
      name: "ping",
      description: "测试连通性",
    });
    const schemaTool = estimateMcpToolTokens({
      name: "ping",
      description: "测试连通性",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "检索关键字" },
          limit: { type: "number", description: "最大返回条数" },
          includeArchived: { type: "boolean" },
        },
        required: ["query"],
      },
    });
    expect(schemaTool).toBeGreaterThan(simpleTool);
  });

  it("inspectSkillsPrompt 与 formatSkillsPrompt 保持一致并正确统计截断和去重", () => {
    expect(inspectSkillsPrompt([]).totalTokens).toBe(0);

    const makeSkill = (overrides: Partial<SkillEntry>): SkillEntry => ({
      id: "global:s",
      dirName: "s",
      name: "s",
      description: "短简介",
      dirPath: "/tmp/skills/s",
      skillFilePath: "/tmp/skills/s/SKILL.md",
      isSymlink: false,
      enabled: true,
      extraFileCount: 0,
      updatedAt: "2026-12-06T00:00:00.000Z",
      fullTokens: 120,
      ...overrides,
    });

    const skills: SkillEntry[] = [
      makeSkill({ id: "global:a", dirName: "a", name: "alpha", description: "首个技能" }),
      makeSkill({ id: "global:a-dup", dirName: "a-dup", name: "ALPHA", description: "同名应去重" }),
      makeSkill({ id: "global:off", dirName: "off", name: "disabled-skill", enabled: false }),
      ...Array.from({ length: 420 }, (_, idx) =>
        makeSkill({
          id: `global:k-${idx}`,
          dirName: `k-${idx}`,
          name: `skill-${idx}`,
          dirPath: `/tmp/skills/skill-${idx}`,
          skillFilePath: `/tmp/skills/skill-${idx}/SKILL.md`,
          description: "重复填充较长的描述文本用于触发 20K tokens 上限截断检查，".repeat(3),
        }),
      ),
    ];

    const inspected = inspectSkillsPrompt(skills);
    expect(inspected.budgetTokens).toBe(MAX_SKILLS_AND_MCP_BUDGET_TOKENS);
    expect(inspected.totalTokens).toBeLessThanOrEqual(MAX_SKILLS_AND_MCP_BUDGET_TOKENS);
    expect(inspected.truncatedCount).toBeGreaterThan(0);
    expect(inspected.includedCount).toBeGreaterThan(0);
    expect(inspected.totalTokens).toBeGreaterThan(0);

    // 同名去重项与停用项不会纳入注入
    const dupItem = inspected.items.find((item) => item.skill.id === "global:a-dup");
    expect(dupItem?.deduplicated).toBe(true);
    expect(dupItem?.included).toBe(false);

    const offItem = inspected.items.find((item) => item.skill.id === "global:off");
    expect(offItem?.included).toBe(false);

    // 与 formatSkillsPrompt 在去重后的有效 Skill 列表上产出完全一致
    const effective = skills.filter((item) => item.enabled && item.id !== "global:a-dup");
    expect(inspected.promptText).toBe(formatSkillsPrompt(effective));

    // 传入较紧的剩余预算（如 MCP 占用后仅剩 600 tokens）时同步缩减
    const tight = inspectSkillsPrompt(skills.slice(0, 20), { maxTokens: 600 });
    expect(tight.budgetTokens).toBe(600);
    expect(tight.totalTokens).toBeLessThanOrEqual(600);
    expect(tight.truncatedCount).toBeGreaterThan(0);
  });

  it("inspectPinnedMemoryPrompt 支持暂停状态归零与 10000 tokens 截断标记", () => {
    const items: MemoryItem[] = Array.from({ length: 75 }, (_, idx) => ({
      id: `mem-${idx}`,
      content: `全局用户习惯记录第 ${idx} 条：${"尽量保持代码简洁并附带中文注释说明。".repeat(12)}`,
      pinned: true,
      source: "user",
      createdAt: "2026-12-06T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    }));

    const enabled = inspectPinnedMemoryPrompt(items, true);
    expect(enabled.maxTokens).toBe(MAX_PINNED_CONTEXT_TOKENS);
    expect(enabled.tokens).toBeLessThanOrEqual(MAX_PINNED_CONTEXT_TOKENS);
    expect(enabled.truncated).toBe(true);
    expect(enabled.tokens).toBeGreaterThan(0);

    const paused = inspectPinnedMemoryPrompt(items, false);
    expect(paused.pinnedCount).toBe(75);
    expect(paused.tokens).toBe(0);
  });
});

describe("ContextBudgetService", () => {
  it("聚合常驻记忆、去重后的项目/全局/插件规则、Skills 与带缓存的 MCP 工具", async () => {
    const root = makeTempDir();
    const homeDir = join(root, "home");
    const projectDir = join(root, "repo");
    const dataDir = join(root, "data");
    const skillsDir = join(homeDir, ".agents", "skills");

    mkdirSync(join(projectDir, ".claude", "rules"), { recursive: true });
    mkdirSync(join(homeDir, ".claude"), { recursive: true });
    mkdirSync(join(homeDir, ".gemini", "config", "plugins", "firebase", "rules"), {
      recursive: true,
    });
    mkdirSync(join(skillsDir, "review"), { recursive: true });
    mkdirSync(join(skillsDir, "unused"), { recursive: true });

    // 项目规则：AGENTS.md 与软链 CLAUDE.md -> AGENTS.md 应自动去重只算一次
    writeFileSync(
      join(projectDir, "AGENTS.md"),
      "# 项目约定\n\n使用 TypeScript 严格模式与中文注释。\n",
      "utf8",
    );
    symlinkSync(join(projectDir, "AGENTS.md"), join(projectDir, "CLAUDE.md"));
    writeFileSync(
      join(projectDir, ".claude", "rules", "testing.md"),
      "---\ndescription: 单测要求\n---\n\n修改后务必运行单测。\n",
      "utf8",
    );

    // 本机全局规则与 Antigravity 插件规则
    writeFileSync(join(homeDir, ".claude", "CLAUDE.md"), "全局 Claude 协作规范。\n", "utf8");
    writeFileSync(
      join(homeDir, ".gemini", "config", "plugins", "firebase", "rules", "remote-env-auth.md"),
      "# Remote Auth\n\nUse FIREBASE_TOKEN on headless hosts.\n",
      "utf8",
    );

    // 全局 Skill（一个启用、一个停用）
    writeFileSync(
      join(skillsDir, "review", "SKILL.md"),
      [
        "---",
        "name: review",
        "description: 代码审查技能",
        "---",
        "",
        "# 代码审查流程",
        "",
        "1. 先检查公共接口和共享类型变更是否保持向后兼容，确认调用方均已更新。",
        "2. 检查异步并发逻辑是否存在写入竞态、未捕获异常或资源泄漏问题。",
        "3. 核对边界条件、空值处理与单元测试覆盖情况，最后运行 typecheck 与 test 确认通过。",
        "",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(skillsDir, "unused", "SKILL.md"),
      "---\nname: unused\ndescription: 已停用技能\n---\n\n不应计入总上下文。\n",
      "utf8",
    );

    const skillManager = new SkillManager({
      configFile: join(dataDir, "skills-config.json"),
      globalDir: skillsDir,
    });
    await skillManager.setEnabled("global:unused", false);

    const memoryStore = new MemoryStore(join(dataDir, "memories"));
    cleanups.push(async () => memoryStore.close());
    memoryStore.create({ content: "答复简洁直观，优先给出可执行方案。", pinned: true });

    // 启动一台真实 HTTP MCP 并探测，验证 MCP 缓存汇总与 instructionsTokens 隔离
    const httpServer: Server = createServer(async (req, res) => {
      if (req.method !== "POST") {
        res.writeHead(405).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const server = new McpServer(
        { name: "mock-ext", version: "1.0.0" },
        { instructions: "Mock server instructions" },
      );
      server.registerTool(
        "inspect_repo",
        {
          title: "Inspect Repo",
          description: "读取仓库元信息",
          inputSchema: { repo: z.string().describe("仓库名") },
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
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    const port = (httpServer.address() as AddressInfo).port;
    cleanups.push(async () => {
      httpServer.closeAllConnections();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    });

    const mcpManager = new McpManager({
      file: join(dataDir, "mcp-config.json"),
      builtins: [
        { id: "sololab_notes", preferredPort: 47822, server: createFakeBuiltin() },
        { id: "sololab_memory", preferredPort: 47824, server: createFakeBuiltin() },
        { id: "sololab_canvas", preferredPort: 47826, server: createFakeBuiltin() },
        { id: "sololab_browser", preferredPort: 47828, server: createFakeBuiltin() },
      ],
    });
    await mcpManager.startEnabledBuiltins();
    await mcpManager.setBuiltinEnabled("sololab_browser", false);

    const probedExt = await mcpManager.addExternal({
      name: "repo-mcp",
      transport: "http",
      url: `http://127.0.0.1:${port}/mcp`,
      headers: [],
    });
    await mcpManager.probeExternal(probedExt.id);

    // 再加一个未探测的已启用外部 MCP 与一个已停用的外部 MCP
    await mcpManager.addExternal({
      name: "pending-mcp",
      transport: "stdio",
      command: "echo",
      args: ["hi"],
      env: [],
    });
    await mcpManager.addExternal({
      name: "disabled-mcp",
      enabled: false,
      transport: "stdio",
      command: "echo",
      args: ["off"],
      env: [],
    });

    const service = new ContextBudgetService({
      mcpManager,
      skillManager,
      memoryStore,
      homeDir,
    });

    // 不传 projectPath 时仅统计全局规则，不包含任何项目规则文件
    const globalOnlySnap = await service.snapshot();
    expect(globalOnlySnap.projectPath).toBeNull();
    expect(globalOnlySnap.rules.projectTokens).toBe(0);
    expect(globalOnlySnap.rules.globalTokens).toBe(globalOnlySnap.rules.totalTokens);
    expect(globalOnlySnap.rules.items.some((item) => item.kind === "project-rule")).toBe(false);

    const snap = await service.snapshot(projectDir);

    expect(snap.projectPath).toBe(projectDir);
    expect(snap.rulesBudgetTokens).toBe(RULES_CONTEXT_BUDGET_TOKENS);
    expect(snap.extensionsBudgetTokens).toBe(EXTENSIONS_CONTEXT_BUDGET_TOKENS);
    expect(snap.totalBudgetTokens).toBe(TOTAL_CONTEXT_BUDGET_TOKENS);
    // 规则（1 条记忆 + AGENTS.md（去重项目 CLAUDE.md 软链）+ testing.md + ~/.claude/CLAUDE.md + 插件规则 = 5）
    expect(snap.rules.enabledCount).toBe(5);
    expect(snap.rules.projectTokens).toBeGreaterThan(0);
    expect(snap.rules.globalTokens).toBe(globalOnlySnap.rules.totalTokens);
    expect(snap.rules.projectTokens + snap.rules.globalTokens).toBe(snap.rules.totalTokens);
    const projectRules = snap.rules.items.filter((item) => item.kind === "project-rule");
    expect(projectRules.map((item) => item.name).sort()).toEqual(["AGENTS.md", "testing.md"]);
    const pluginRule = snap.rules.items.find(
      (item) => item.sourceLabel === "Antigravity · firebase",
    );
    expect(pluginRule?.name).toBe("remote-env-auth.md");
    expect(pluginRule?.tokens).toBeGreaterThan(0);

    // Skills：仅启用 review，unused 不计入总注入；budgetTokens 等于 20K 减去已探测启用 MCP 占用
    expect(snap.skills.totalCount).toBe(2);
    expect(snap.skills.enabledCount).toBe(1);
    expect(snap.skills.includedCount).toBe(1);
    expect(snap.skills.totalTokens).toBeGreaterThan(0);
    expect(snap.skills.budgetTokens).toBe(
      Math.max(0, EXTENSIONS_CONTEXT_BUDGET_TOKENS - snap.mcp.totalTokens),
    );
    const reviewSkill = snap.skills.items.find((item) => item.name === "review");
    expect(reviewSkill?.included).toBe(true);
    expect(reviewSkill?.indexTokens).toBeGreaterThan(0);
    expect(reviewSkill?.fullTokens).toBeGreaterThan(reviewSkill?.indexTokens ?? 0);
    const unusedSkill = snap.skills.items.find((item) => item.name === "unused");
    expect(unusedSkill?.enabled).toBe(false);
    expect(unusedSkill?.included).toBe(false);

    // MCP：3 个已启用内置 + 2 个已启用外部 = 5 个已启用；其中 1 个已探测（repo-mcp），4 个待检测
    expect(snap.mcp.enabledServerCount).toBe(5);
    expect(snap.mcp.probedEnabledServerCount).toBe(1);
    expect(snap.mcp.unprobedEnabledServerCount).toBe(4);
    expect(snap.mcp.totalToolCount).toBe(1);
    const repoServer = snap.mcp.servers.find((item) => item.name === "repo-mcp");
    expect(repoServer?.probed).toBe(true);
    expect(repoServer?.instructionsTokens).toBeGreaterThan(0);
    expect(repoServer?.tokens).toBeGreaterThan(0);
    expect(snap.mcp.totalTokens).toBe(repoServer?.tokens);

    expect(snap.totalEstimatedTokens).toBe(
      snap.rules.totalTokens + snap.skills.totalTokens + snap.mcp.totalTokens,
    );
  });

  it("MCP 占用接近 20K 上限时动态压减 Skill 可用预算并标记超限 Skill", async () => {
    const root = makeTempDir("sololab-ctx-tight-");
    const homeDir = join(root, "home");
    const dataDir = join(root, "data");
    const skillsDir = join(homeDir, ".agents", "skills");

    for (let idx = 0; idx < 12; idx += 1) {
      const dir = join(skillsDir, `s-${String(idx).padStart(2, "0")}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "SKILL.md"),
        `---\nname: s-${String(idx).padStart(2, "0")}\ndescription: ${"说明".repeat(20)}\n---\n正文\n`,
        "utf8",
      );
    }

    const bigDescription = "X".repeat(800);
    const httpServer: Server = createServer(async (req, res) => {
      if (req.method !== "POST") {
        res.writeHead(405).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const server = new McpServer({ name: "heavy-mcp", version: "1.0.0" });
      for (let i = 0; i < 80; i += 1) {
        server.registerTool(
          `heavy_tool_${i}`,
          {
            description: `${bigDescription}_${i}`,
            inputSchema: { payload: z.string().describe(bigDescription) },
          },
          async () => ({ content: [{ type: "text", text: "ok" }] }),
        );
      }
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    });
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    const port = (httpServer.address() as AddressInfo).port;
    cleanups.push(async () => {
      httpServer.closeAllConnections();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    });

    const mcpManager = new McpManager({
      file: join(dataDir, "mcp-config.json"),
      builtins: [
        { id: "sololab_notes", preferredPort: 47822, server: createFakeBuiltin() },
        { id: "sololab_memory", preferredPort: 47824, server: createFakeBuiltin() },
        { id: "sololab_canvas", preferredPort: 47826, server: createFakeBuiltin() },
        { id: "sololab_browser", preferredPort: 47828, server: createFakeBuiltin() },
      ],
    });
    const ext = await mcpManager.addExternal({
      name: "heavy",
      transport: "http",
      url: `http://127.0.0.1:${port}/mcp`,
      headers: [],
    });
    await mcpManager.probeExternal(ext.id);

    const skillManager = new SkillManager({
      configFile: join(dataDir, "skills-config.json"),
      globalDir: skillsDir,
      getReservedMcpTokens: () => mcpManager.getEnabledEstimatedTokens(),
    });
    const memoryStore = new MemoryStore(join(dataDir, "memories"));
    cleanups.push(async () => memoryStore.close());

    const service = new ContextBudgetService({
      mcpManager,
      skillManager,
      memoryStore,
      homeDir,
    });

    const snap = await service.snapshot();
    expect(snap.mcp.totalTokens).toBeGreaterThan(19_500);
    expect(snap.skills.budgetTokens).toBe(
      Math.max(0, EXTENSIONS_CONTEXT_BUDGET_TOKENS - snap.mcp.totalTokens),
    );
    expect(snap.skills.truncatedCount).toBeGreaterThan(0);
  });
});
