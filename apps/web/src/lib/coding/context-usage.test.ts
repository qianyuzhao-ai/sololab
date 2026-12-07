import type { ContextBudgetSnapshot, ContextRuleItem } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  buildContextUsageDetails,
  buildContextWindowBreakdown,
  buildSystemBaselineKey,
  countSessionCompactions,
  estimateActiveMessages,
  filterContextRulesForPreset,
  getCachedSystemBaseline,
  setCachedSystemBaseline,
} from "./context-usage.ts";
import { type AgentSessionState, type AgentTurn, createSessionState } from "./session-reducer.ts";

function makeRule(
  id: string,
  name: string,
  kind: ContextRuleItem["kind"],
  sourceLabel: string,
  tokens: number,
  enabled = true,
): ContextRuleItem {
  return {
    id,
    name,
    kind,
    sourceLabel,
    enabled,
    summary: "",
    chars: tokens * 4,
    tokens,
  };
}

function makeBudget(rulesItems: ContextRuleItem[]): ContextBudgetSnapshot {
  return {
    generatedAt: "2026-12-07T00:00:00.000Z",
    projectPath: "/repo/demo",
    referenceBudgetTokens: 20_000,
    rulesBudgetTokens: 10_000,
    extensionsBudgetTokens: 20_000,
    totalBudgetTokens: 30_000,
    totalEstimatedTokens: 5_000,
    rules: {
      totalTokens: rulesItems.reduce((sum, item) => sum + (item.enabled ? item.tokens : 0), 0),
      projectTokens: 0,
      globalTokens: 0,
      enabledCount: rulesItems.filter((item) => item.enabled).length,
      items: rulesItems,
    },
    skills: {
      totalTokens: 1_200,
      budgetTokens: 20_000,
      overheadTokens: 60,
      untruncatedIndexTokens: 1_200,
      enabledFullTokens: 8_000,
      usedChars: 4_000,
      maxChars: 20_000,
      totalCount: 3,
      enabledCount: 2,
      includedCount: 2,
      truncatedCount: 0,
      items: [],
    },
    mcp: {
      totalTokens: 800,
      enabledServerCount: 2,
      probedEnabledServerCount: 2,
      unprobedEnabledServerCount: 0,
      totalToolCount: 8,
      servers: [],
    },
  };
}

function makeTurn(
  id: string,
  items: AgentTurn["items"],
  status: AgentTurn["status"] = "completed",
): AgentTurn {
  return { id, status, items };
}

describe("context-usage", () => {
  it("countSessionCompactions 能统计显式、隐式骤降并在同轮同时存在时不重复计数", () => {
    const base = createSessionState();

    // 显式 compaction + 同轮骤降 -> 算 1 次；后续又出现 1 次纯历史骤降 -> 合计 2 次。
    const state: AgentSessionState = {
      ...base,
      turns: [
        makeTurn("t1", []),
        makeTurn("t2", [{ id: "c1", type: "compaction" }]),
        makeTurn("t3", []),
        makeTurn("t4", []),
      ],
      usageHistory: [
        { turnId: "t1", used: 120_000, size: 512_000 },
        { turnId: "t2", used: 38_000, size: 512_000 },
        { turnId: "t3", used: 160_000, size: 512_000 },
        { turnId: "t4", used: 50_000, size: 512_000 },
      ],
    };
    expect(countSessionCompactions(state)).toBe(2);

    // 仅有 1 次显式 compaction、尚无回落记录也算 1 次。
    const explicitOnly: AgentSessionState = {
      ...base,
      turns: [makeTurn("t1", [{ id: "c1", type: "compaction" }])],
      usageHistory: [{ turnId: "t1", used: 42_000, size: 512_000 }],
    };
    expect(countSessionCompactions(explicitOnly)).toBe(1);
  });

  it("filterContextRulesForPreset 按 Agent 预设精确隔离无关规则", () => {
    const items: ContextRuleItem[] = [
      makeRule("mem", "SoloLab 全局常驻记忆", "sololab-memory", "SoloLab 记忆", 300),
      makeRule("p-agents", "AGENTS.md", "project-rule", "当前项目", 400),
      makeRule("p-claude", "CLAUDE.md", "project-rule", "当前项目", 500),
      makeRule("p-gemini", "GEMINI.md", "project-rule", "当前项目", 600),
      makeRule("g-gemini", "GEMINI.md", "global-rule", "全局 · Gemini", 700),
      makeRule("g-pi", "AGENTS.md", "global-rule", "全局 · Pi", 250),
      makeRule("g-agents", "AGENTS.md", "global-rule", "全局 · Agents", 150),
      makeRule("g-plugin", "rule.md", "global-rule", "Antigravity · firebase", 200),
      makeRule("g-claude-off", "CLAUDE.md", "global-rule", "全局 · Claude", 900, false),
    ];

    const agy = filterContextRulesForPreset(items, "agy");
    expect(agy.items.map((i) => i.id)).toEqual([
      "mem",
      "p-agents",
      "p-gemini",
      "g-gemini",
      "g-agents",
      "g-plugin",
    ]);
    expect(agy.enabledTokens).toBe(300 + 400 + 600 + 700 + 150 + 200);

    const grok = filterContextRulesForPreset(items, "grok");
    expect(grok.items.map((i) => i.id)).toEqual(["mem", "p-agents", "g-agents"]);
    expect(grok.enabledTokens).toBe(300 + 400 + 150);

    const pi = filterContextRulesForPreset(items, "pi");
    expect(pi.items.map((i) => i.id)).toEqual(["mem", "p-agents", "g-pi", "g-agents"]);
    expect(pi.enabledTokens).toBe(300 + 400 + 250 + 150);

    const claude = filterContextRulesForPreset(items, "claude");
    expect(claude.items.map((i) => i.id)).toEqual(["mem", "p-claude", "g-claude-off"]);
    expect(claude.enabledTokens).toBe(300 + 500);
  });

  it("estimateActiveMessages 忽略压缩前历史、跳过记忆/技能注入重复并排出 Top 5 工具", () => {
    const base = createSessionState();
    const state: AgentSessionState = {
      ...base,
      turns: [
        makeTurn("t1", [
          {
            id: "u1",
            type: "userMessage",
            blocks: [{ type: "text", text: "被压缩掉的旧消息".repeat(100) }],
          },
          { id: "c1", type: "compaction" },
          {
            id: "u2",
            type: "userMessage",
            blocks: [{ type: "text", text: "压缩后的新问题" }],
          },
        ]),
        makeTurn("t2", [
          {
            id: "u3",
            type: "userMessage",
            blocks: [{ type: "text", text: "继续查一下" }],
            // rawBlocks 带了注入内容，不应计入用户消息。
            rawBlocks: [{ type: "text", text: "X".repeat(20_000) }],
          },
          { id: "th1", type: "thought", text: "先思考一下步骤" },
          { id: "a1", type: "agentMessage", text: "好的，正在查看。", blocks: [] },
          ...Array.from({ length: 7 }, (_, i) => ({
            id: `tc-${i}`,
            type: "toolCall" as const,
            toolCallId: `call-${i}`,
            title: `工具 ${i}`,
            name: `tool_${i}`,
            status: "completed" as const,
            content: [],
            locations: [],
            rawOutput: "A".repeat((i + 1) * 80),
          })),
        ]),
      ],
    };

    const est = estimateActiveMessages(state);
    expect(est.hasCompactionBefore).toBe(true);
    expect(est.userTokens).toBeLessThan(100);
    expect(est.thoughtTokens).toBeGreaterThan(0);
    expect(est.assistantTokens).toBeGreaterThan(est.thoughtTokens);
    expect(est.topTools).toHaveLength(5);
    expect(est.topTools[0]?.toolCallId).toBe("call-6");
    expect(est.topTools[4]?.toolCallId).toBe("call-2");
  });

  it("buildContextWindowBreakdown 支持首轮基线校准、压缩摘要分摊及极端低 used 严格守恒", () => {
    const rules = [
      makeRule("mem", "SoloLab 全局常驻记忆", "sololab-memory", "SoloLab 记忆", 400),
      makeRule("p1", "AGENTS.md", "project-rule", "当前项目", 600),
    ];
    const budget = makeBudget(rules); // rules=1000, skills=1200, mcp=800 -> static=3000

    // 第 1 轮：used=14_000，消息约 10 token -> 残差 ~10_990 被校准为系统基线。
    const firstTurn: AgentSessionState = {
      ...createSessionState(),
      turns: [
        makeTurn("t1", [
          { id: "u1", type: "userMessage", blocks: [{ type: "text", text: "hi" }] },
          { id: "a1", type: "agentMessage", text: "hello", blocks: [] },
        ]),
      ],
      usage: { used: 14_000, size: 512_000 },
      usageHistory: [{ turnId: "t1", used: 14_000, size: 512_000 }],
    };

    const first = buildContextWindowBreakdown({
      sessionState: firstTurn,
      contextBudget: budget,
      presetId: "agy",
    });
    expect(first).not.toBeNull();
    expect(first?.calibratedSystemBaseline).toBeGreaterThan(10_500);
    expect(first?.categories.slice(0, 5).reduce((s, c) => s + c.tokens, 0)).toBe(14_000);
    expect(first?.remaining).toBe(512_000 - 14_000);

    const cacheKey = buildSystemBaselineKey("agy", "gemini-4-neon");
    setCachedSystemBaseline(cacheKey, first?.calibratedSystemBaseline ?? 0);
    expect(getCachedSystemBaseline(cacheKey)).toBe(first?.calibratedSystemBaseline);

    // 发生 2 次压缩后，used=193_900，messages 吸收剩余并拆出早期压缩摘要。
    const compactedState: AgentSessionState = {
      ...firstTurn,
      turns: [
        ...firstTurn.turns,
        makeTurn("t2", [
          { id: "c1", type: "compaction" },
          { id: "u2", type: "userMessage", blocks: [{ type: "text", text: "继续执行" }] },
          { id: "a2", type: "agentMessage", text: "已完成第 2 步。", blocks: [] },
        ]),
        makeTurn("t3", [
          { id: "c2", type: "compaction" },
          { id: "u3", type: "userMessage", blocks: [{ type: "text", text: "核验一下" }] },
          { id: "a3", type: "agentMessage", text: "全部核验通过。", blocks: [] },
        ]),
      ],
      usage: { used: 193_900, size: 512_000 },
      usageHistory: [
        { turnId: "t1", used: 180_000, size: 512_000 },
        { turnId: "t2", used: 65_000, size: 512_000 },
        { turnId: "t3", used: 193_900, size: 512_000 },
      ],
    };

    const details = buildContextUsageDetails(compactedState);
    expect(details?.percentExact).toBe(37.9);
    expect(details?.remainingPercentExact).toBe(62.1);
    expect(details?.compactionCount).toBe(2);

    const compacted = buildContextWindowBreakdown({
      sessionState: compactedState,
      contextBudget: budget,
      presetId: "agy",
      cachedSystemBaseline: getCachedSystemBaseline(cacheKey),
    });
    expect(compacted).not.toBeNull();
    expect(compacted?.percentExact).toBe(37.9);
    expect(compacted?.compactionCount).toBe(2);
    const usedSum = compacted?.categories.slice(0, 5).reduce((s, c) => s + c.tokens, 0);
    expect(usedSum).toBe(193_900);
    expect(compacted?.messagesDetail.compactedSummaryTokens).toBeGreaterThan(100_000);
    const msgSum =
      (compacted?.messagesDetail.userTokens ?? 0) +
      (compacted?.messagesDetail.assistantTokens ?? 0) +
      (compacted?.messagesDetail.toolTokens ?? 0) +
      (compacted?.messagesDetail.compactedSummaryTokens ?? 0);
    expect(msgSum).toBe(compacted?.categories.find((c) => c.id === "messages")?.tokens);

    // 极端情况：used 小于静态已知项时等比收敛且严格守恒。
    const tiny = buildContextWindowBreakdown({
      sessionState: { ...firstTurn, usage: { used: 1_000, size: 256_000 } },
      contextBudget: budget,
      presetId: "grok",
      cachedSystemBaseline: 8_000,
    });
    expect(tiny?.categories.slice(0, 5).reduce((s, c) => s + c.tokens, 0)).toBe(1_000);
    expect(tiny?.remaining).toBe(255_000);

    // 长会话无缓存且本地消息估算偏高导致 residual <= 0 时，「系统与内置工具」按预设上限兜底而不显示 0。
    const longOverestimated: AgentSessionState = {
      ...createSessionState(),
      turns: [
        makeTurn("t1", [
          { id: "u1", type: "userMessage", blocks: [{ type: "text", text: "hi" }] },
          { id: "a1", type: "agentMessage", text: "A".repeat(2_000_000), blocks: [] },
        ]),
      ],
      usage: { used: 420_400, size: 1_050_000 },
      usageHistory: [{ turnId: "t1", used: 420_400, size: 1_050_000 }],
    };
    const longBreakdown = buildContextWindowBreakdown({
      sessionState: longOverestimated,
      contextBudget: budget,
      presetId: "agy",
    });
    expect(longBreakdown?.categories.find((c) => c.id === "system")?.tokens).toBe(12_000);
    expect(longBreakdown?.categories.slice(0, 5).reduce((s, c) => s + c.tokens, 0)).toBe(420_400);
    expect(longBreakdown?.remaining).toBe(1_050_000 - 420_400);
  });
});
