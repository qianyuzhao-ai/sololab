import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractAgyPlanLabelFromMeta } from "../src/main/agent-center.ts";
import { estimateTurnCost, listModelPrices } from "../src/main/usage-pricing.ts";
import {
  formatCodexPlanLabel,
  formatQuotaExecError,
  isOfficialDeepSeekBaseUrl,
  parseAgyUsageJson,
  parseCodexRateLimits,
  parseDeepSeekBalance,
  parseGrokBilling,
  UsageQuotaService,
} from "../src/main/usage-quota.ts";
import { UsageStore } from "../src/main/usage-store.ts";
import { UsageTracker } from "../src/main/usage-tracker.ts";

const stores: UsageStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

function makeStore(nowMs = Date.parse("2026-12-04T08:00:00.000Z")) {
  let current = nowMs;
  const dir = mkdtempSync(join(tmpdir(), "sololab-usage-store-"));
  const store = new UsageStore(dir, { now: () => current });
  stores.push(store);
  return {
    dir,
    store,
    setNow(next: number) {
      current = next;
    },
  };
}

describe("usage-pricing", () => {
  it("按模型单价计算参考费用与缓存节省金额", () => {
    const result = estimateTurnCost("Gemini 4 Neon High", {
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      cachedReadTokens: 1_000_000,
    });
    // Neon: input $2/M, output $12/M, cachedRead $0.2/M
    expect(result.costUsd).toBeCloseTo(2 + 6 + 0.2, 6);
    expect(result.savedByCacheUsd).toBeCloseTo(1.8, 6);
  });

  it("按 Grok 4.7 与 Fast 单价估算费用", () => {
    const standard = estimateTurnCost("Grok 4.7", {
      inputTokens: 15_346,
      outputTokens: 1,
      thoughtTokens: 29,
      cachedReadTokens: 1_664,
    });
    // 与 grok agent stdio 返回的 costUsdTicks = 317040000 ($0.031704) 完全一致
    expect(standard.costUsd).toBeCloseTo(0.031704, 6);

    const fast = estimateTurnCost("grok-4.7-build-fast", {
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      cachedReadTokens: 1_000_000,
    });
    expect(fast.costUsd).toBeCloseTo(4 + 6 + 1, 6);
  });

  it("按 DeepSeek 与 DeepSeek Flash 单价估算费用", () => {
    const flash = estimateTurnCost("deepseek/deepseek-flash", {
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      cachedReadTokens: 1_000_000,
    });
    expect(flash.costUsd).toBeCloseTo(0.3 + 0.6 + 0.006, 6);

    const pro = estimateTurnCost("deepseek/deepseek-v4-pro", {
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      cachedReadTokens: 1_000_000,
    });
    expect(pro.costUsd).toBeCloseTo(1.32 + 1.98 + 0.044, 6);
  });
});

describe("UsageStore", () => {
  it("记录每轮用量并正确汇总今日 / 7 天 / 按模型统计", () => {
    const base = Date.parse("2026-12-04T08:00:00.000Z");
    const { store } = makeStore(base);

    store.recordTurn({
      sessionId: "s1",
      presetId: "agy",
      modelId: "Gemini 4 Neon High",
      startedAt: base - 10_000,
      finishedAt: base - 2_000,
      ttftMs: 1200,
      genDurationMs: 6800,
      inputTokens: 100_000,
      outputTokens: 680,
      cachedReadTokens: 900_000,
      totalTokens: 1_000_680,
    });
    store.recordTurn({
      sessionId: "s2",
      presetId: "agy",
      modelId: "Claude Opus 5.5",
      startedAt: base - 2 * 24 * 60 * 60 * 1000,
      finishedAt: base - 2 * 24 * 60 * 60 * 1000 + 5_000,
      ttftMs: 800,
      genDurationMs: 4200,
      inputTokens: 50_000,
      outputTokens: 420,
      cachedReadTokens: 0,
      totalTokens: 50_420,
    });

    const today = store.summary("today");
    expect(today.requests).toBe(1);
    expect(today.cacheHitRate).toBeCloseTo(0.9, 6);
    expect(today.avgTtftMs).toBe(1200);
    expect(today.avgTokensPerSec).toBeCloseTo(100, 1);
    expect(today.byModel).toHaveLength(1);

    const week = store.summary("7d");
    expect(week.requests).toBe(2);
    expect(week.daily).toHaveLength(7);
    expect(week.byModel).toHaveLength(2);
    expect(week.byModel[0]?.modelId).toBe("Claude Opus 5.5");
  });

  it("持久化并恢复菜单栏开关与自动识别的 Antigravity 套餐标签", () => {
    const { dir, store } = makeStore();
    expect(store.getSettings()).toEqual({ menuBarEnabled: true });
    expect(store.getAgyPlanLabel()).toBeUndefined();

    const saved = store.saveSettings({ menuBarEnabled: false });
    expect(saved).toEqual({ menuBarEnabled: false });

    store.setAgyPlanLabel("Ultra");
    expect(store.getAgyPlanLabel()).toBe("Ultra");

    const reopened = new UsageStore(dir);
    stores.push(reopened);
    expect(reopened.getSettings()).toEqual({ menuBarEnabled: false });
    expect(reopened.getAgyPlanLabel()).toBe("Ultra");
  });

  it("支持按 presetId / modelId 筛选 summary 与 recentTurns，并返回全库 availablePresets / availableModels", () => {
    const base = Date.parse("2026-12-04T08:00:00.000Z");
    const { store } = makeStore(base);

    store.recordTurn({
      sessionId: "s-agy",
      presetId: "agy",
      modelId: "Gemini 4 Neon",
      startedAt: base - 20_000,
      finishedAt: base - 15_000,
      ttftMs: 500,
      genDurationMs: 2000,
      inputTokens: 1000,
      outputTokens: 200,
      totalTokens: 1200,
    });
    store.recordTurn({
      sessionId: "s-grok",
      presetId: "grok",
      modelId: "Grok 4.7",
      startedAt: base - 10_000,
      finishedAt: base - 5_000,
      ttftMs: 300,
      genDurationMs: 1000,
      inputTokens: 2000,
      outputTokens: 100,
      thoughtTokens: 50,
      totalTokens: 2150,
    });

    const grokOnly = store.summary("all", [], { presetId: "grok" });
    expect(grokOnly.requests).toBe(1);
    expect(grokOnly.byPreset).toHaveLength(1);
    expect(grokOnly.byPreset[0]?.presetId).toBe("grok");
    expect(grokOnly.availablePresets).toEqual(["agy", "grok"]);
    expect(grokOnly.availableModels).toEqual(["Gemini 4 Neon", "Grok 4.7"]);

    const logs = store.recentTurns({ range: "all", presetId: "grok" });
    expect(logs).toHaveLength(1);
    expect(logs[0]?.modelId).toBe("Grok 4.7");
    expect(logs[0]?.tokensPerSec).toBeCloseTo(150, 1);

    const allLogs = store.recentTurns({ limit: 1 });
    expect(allLogs).toHaveLength(1);
    expect(allLogs[0]?.sessionId).toBe("s-grok");

    const secondPage = store.recentTurns({ limit: 1, offset: 1 });
    expect(secondPage).toHaveLength(1);
    expect(secondPage[0]?.sessionId).toBe("s-agy");

    const prices = listModelPrices();
    expect(prices.some((item) => item.label.includes("Grok"))).toBe(true);
    expect(prices.at(-1)?.pattern).toBe("*");
  });
});

describe("UsageTracker", () => {
  it("跟踪活跃任务、TTFT 并在 prompt 完成后写入 UsageStore", () => {
    let now = 1_700_000_000_000;
    const { store } = makeStore(now);
    const tracker = new UsageTracker(store, { now: () => now });

    tracker.recordSessionConfig("sess-1", [
      {
        id: "model",
        name: "Model",
        type: "select",
        category: "model",
        currentValue: "neon-high",
        options: [{ value: "neon-high", name: "Gemini 4 Neon High" }],
      },
    ]);

    const finish = tracker.beginPrompt("sess-1", "agy");
    expect(tracker.activeTasks()).toHaveLength(1);
    expect(tracker.activeTasks()[0]?.streaming).toBe(false);

    now += 1500;
    tracker.onSessionUpdate({
      sessionId: "sess-1",
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "hi" },
      },
    });
    expect(tracker.activeTasks()[0]?.streaming).toBe(true);
    expect(tracker.activeTasks()[0]?.firstTokenAt).toBe(now);

    now += 2000;
    finish({
      stopReason: "end_turn",
      usage: {
        inputTokens: 1000,
        outputTokens: 400,
        cachedReadTokens: 3000,
        totalTokens: 4400,
      },
    });

    expect(tracker.activeTasks()).toHaveLength(0);
    const summary = store.summary("all");
    expect(summary.requests).toBe(1);
    expect(summary.avgTtftMs).toBe(1500);
    expect(summary.avgTokensPerSec).toBeCloseTo(200, 1);
    expect(summary.byModel[0]?.modelId).toBe("Gemini 4 Neon High");
    expect(summary.byPreset).toHaveLength(1);
    expect(summary.byPreset[0]?.presetId).toBe("agy");
  });

  it("兼容 Grok Build CLI 在 _meta.usage 中返回的 Token、缓存、思考与 costUsdTicks", () => {
    let now = 1_700_000_000_000;
    const { store } = makeStore(now);
    const tracker = new UsageTracker(store, { now: () => now });

    tracker.recordSessionConfig("grok-sess-1", [
      {
        id: "model",
        name: "Model",
        type: "select",
        category: "model",
        currentValue: "grok-4.7",
        options: [{ value: "grok-4.7", name: "Grok 4.7" }],
      },
    ]);

    const finish = tracker.beginPrompt("grok-sess-1", "grok");
    expect(tracker.activeTasks()[0]?.presetId).toBe("grok");

    now += 800;
    tracker.onSessionUpdate({
      sessionId: "grok-sess-1",
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "hi" },
      },
    });

    now += 1000;
    finish({
      stopReason: "end_turn",
      _meta: {
        modelId: "grok-4.7",
        totalTokens: 17049,
        usage: {
          inputTokens: 17010,
          outputTokens: 30,
          totalTokens: 17040,
          cachedReadTokens: 1664,
          cacheCreationTokens: 0,
          reasoningTokens: 29,
          costUsdTicks: 317040000,
        },
      },
    });

    const summary = store.summary("all");
    expect(summary.requests).toBe(1);
    expect(summary.inputTokens).toBe(15346);
    expect(summary.cachedReadTokens).toBe(1664);
    expect(summary.outputTokens).toBe(1);
    expect(summary.thoughtTokens).toBe(29);
    expect(summary.totalTokens).toBe(17040);
    expect(summary.estimatedCostUsd).toBeCloseTo(0.031704, 6);
    expect(summary.avgTokensPerSec).toBeCloseTo(30, 1);
    expect(summary.byModel[0]?.modelId).toBe("Grok 4.7");
    expect(summary.byPreset[0]?.presetId).toBe("grok");
    expect(summary.byPreset[0]?.requests).toBe(1);
  });

  it("标准 usage 同时提供 _meta.costUsd 与 _meta.modelId 时优先采用上报费用（Pi 等适配器）", () => {
    let now = 1_700_000_000_000;
    const { store } = makeStore(now);
    const tracker = new UsageTracker(store, { now: () => now });

    const finish = tracker.beginPrompt("pi-sess-1", "pi");
    now += 500;
    tracker.onSessionUpdate({
      sessionId: "pi-sess-1",
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "ok" },
      },
    });
    now += 1000;
    finish({
      stopReason: "end_turn",
      usage: {
        inputTokens: 1200,
        outputTokens: 150,
        cachedReadTokens: 800,
        thoughtTokens: 50,
        totalTokens: 2200,
      },
      _meta: {
        costUsd: 0.01234,
        modelId: "deepseek/deepseek-v4-pro",
      },
    });

    const summary = store.summary("all");
    expect(summary.requests).toBe(1);
    expect(summary.estimatedCostUsd).toBeCloseTo(0.01234, 6);
    expect(summary.byModel[0]?.modelId).toBe("deepseek/deepseek-v4-pro");
    expect(summary.byPreset[0]?.presetId).toBe("pi");
  });
});

describe("UsageQuotaService", () => {
  const sampleJson = JSON.stringify({
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              {
                id: "gemini-weekly",
                name: "Weekly Limit Remaining",
                window: "weekly",
                remaining_fraction: 0.74,
                reset_time: "2026-12-08T06:03:54Z",
              },
              {
                id: "gemini-5h",
                name: "Five Hour Limit Remaining",
                window: "5h",
                remaining_fraction: 0.78,
                reset_time: "2026-12-04T08:06:28Z",
              },
            ],
          },
          {
            name: "Claude and GPT models",
            buckets: [
              {
                id: "3p-5h",
                name: "Five Hour Limit Remaining",
                window: "5h",
                remaining_fraction: 1,
                reset_time: "1970-01-01T00:00:00Z",
              },
            ],
          },
        ],
      },
    },
  });

  it("解析 agy usage --json 并把 5h 排在 weekly 前面，未使用的 1970 时间转为 null", () => {
    const groups = parseAgyUsageJson(sampleJson);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.buckets.map((b) => b.window)).toEqual(["5h", "weekly"]);
    expect(groups[0]?.buckets[0]?.remainingFraction).toBe(0.78);
    expect(groups[1]?.buckets[0]?.resetTime).toBeNull();
  });

  it("并发刷新合并为单次调用，缓存期内不重复执行", async () => {
    let calls = 0;
    let now = 1_000_000;
    const service = new UsageQuotaService({
      now: () => now,
      staleMs: 60_000,
      execQuota: async () => {
        calls += 1;
        return sampleJson;
      },
    });

    const [a, b] = await Promise.all([service.refresh(), service.refresh()]);
    expect(calls).toBe(1);
    expect(a.groups).toHaveLength(2);
    expect(b.groups).toHaveLength(2);

    now += 10_000;
    await service.refreshIfStale();
    expect(calls).toBe(1);

    now += 60_000;
    await service.refreshIfStale();
    expect(calls).toBe(2);
  });

  it("过期刷新进行中时，snapshot 立即保留上次缓存分组并标记 syncing", async () => {
    let now = 1_000_000;
    let resolveSecond: ((value: string) => void) | undefined;
    let callCount = 0;
    const service = new UsageQuotaService({
      now: () => now,
      staleMs: 60_000,
      execQuota: () => {
        callCount += 1;
        if (callCount === 1) return Promise.resolve(sampleJson);
        return new Promise<string>((resolve) => {
          resolveSecond = resolve;
        });
      },
    });

    await service.refresh();
    expect(service.snapshot().groups).toHaveLength(2);
    expect(service.snapshot().syncing).toBe(false);

    now += 60_000;
    const pending = service.refreshIfStale();
    const duringRefresh = service.snapshot();
    expect(duringRefresh.syncing).toBe(true);
    expect(duringRefresh.groups).toHaveLength(2);

    resolveSecond?.(sampleJson);
    await pending;
    expect(service.snapshot().syncing).toBe(false);
  });

  it("formatQuotaExecError 区分进程超时与 stdout/stderr 错误信息", () => {
    expect(formatQuotaExecError({ killed: true, message: "Command failed" }, "", "")).toBe(
      "获取 Antigravity 配额超时，请稍后重试",
    );

    expect(
      formatQuotaExecError(
        { killed: false, message: "Command failed" },
        '{"status":"ERROR","error":"Token expired\\nPlease login again"}',
        "",
      ),
    ).toBe("获取 Antigravity 配额失败：Token expired");

    expect(
      formatQuotaExecError(
        { killed: false, message: "Command failed" },
        "first stdout line\nsecond line",
        "",
      ),
    ).toBe("获取 Antigravity 配额失败：first stdout line");
  });

  it("上次刷新失败后，即便在缓存期内调用 refreshIfStale 也会立即重试", async () => {
    let now = 1_000_000;
    let calls = 0;
    const service = new UsageQuotaService({
      now: () => now,
      staleMs: 60_000,
      execQuota: async () => {
        calls += 1;
        if (calls === 2) throw new Error("network EOF");
        return sampleJson;
      },
    });

    await service.refresh();
    expect(calls).toBe(1);

    now += 10_000;
    const failed = await service.refresh();
    expect(calls).toBe(2);
    expect(failed.error).toBe("network EOF");

    now += 10_000;
    const retried = await service.refreshIfStale();
    expect(calls).toBe(3);
    expect(retried.error).toBeUndefined();
  });

  it("缓存周期已跨过 resetTime 时，即便未到 staleMs 也会立即刷新", async () => {
    let now = Date.parse("2026-12-04T08:06:00Z");
    let calls = 0;
    const service = new UsageQuotaService({
      now: () => now,
      staleMs: 60_000,
      execQuota: async () => {
        calls += 1;
        return sampleJson;
      },
    });

    await service.refresh();
    expect(calls).toBe(1);

    // sampleJson 的 gemini-5h reset_time 为 2026-12-04T08:06:28Z。
    now = Date.parse("2026-12-04T08:06:30Z");
    await service.refreshIfStale();
    expect(calls).toBe(2);
  });

  it("解析 Codex 免费套餐（30 天周期）与 Plus/Pro（5h + 7d）配额并映射套餐标签", () => {
    expect(formatCodexPlanLabel("free")).toBe("Free");
    expect(formatCodexPlanLabel("plus")).toBe("Plus");
    expect(formatCodexPlanLabel("pro")).toBe("Pro");
    expect(formatCodexPlanLabel("unknown")).toBeUndefined();

    const freeParsed = parseCodexRateLimits({
      rateLimits: {
        limitId: "codex",
        limitName: null,
        primary: {
          usedPercent: 25,
          windowDurationMins: 43200,
          resetsAt: 1799745952,
        },
        secondary: null,
        planType: "free",
      },
    });
    expect(freeParsed.planLabel).toBe("Free");
    expect(freeParsed.groups).toHaveLength(1);
    expect(freeParsed.groups[0]?.name).toBe("Codex");
    expect(freeParsed.groups[0]?.buckets).toEqual([
      {
        id: "codex-primary-43200m",
        name: "Primary Limit",
        window: "custom",
        windowDurationMins: 43200,
        remainingFraction: 0.75,
        resetTime: new Date(1799745952 * 1000).toISOString(),
      },
    ]);

    const proParsed = parseCodexRateLimits({
      rateLimitsByLimitId: {
        codex: {
          limitId: "codex",
          limitName: null,
          primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: 1799000000 },
          secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 1799500000 },
          planType: "pro",
        },
      },
    });
    expect(proParsed.planLabel).toBe("Pro");
    expect(proParsed.groups[0]?.buckets.map((b) => [b.window, b.remainingFraction])).toEqual([
      ["5h", 0.9],
      ["weekly", 0.6],
    ]);
  });

  it("多 Agent 模式下并行拉取 Antigravity 与 Codex 配额，并支持实时 rateLimits 推送", async () => {
    let now = 1_700_000_000_000;
    const service = new UsageQuotaService({
      now: () => now,
      getEnabledProviders: async () => ["agy", "codex"],
      execQuota: async () => {
        throw new Error("未找到 agy CLI");
      },
      execCodexQuota: async () => ({
        rateLimits: {
          limitId: "codex",
          primary: { usedPercent: 12, windowDurationMins: 43200, resetsAt: 1799745952 },
          secondary: null,
          planType: "free",
        },
      }),
    });

    const snap = await service.refresh();
    expect(snap.providers).toHaveLength(2);
    const agy = snap.providers?.find((p) => p.providerId === "agy");
    const codex = snap.providers?.find((p) => p.providerId === "codex");
    expect(agy?.unavailableReason).toContain("未找到 agy");
    expect(codex?.planLabel).toBe("Free");
    expect(codex?.groups[0]?.buckets[0]?.remainingFraction).toBeCloseTo(0.88, 4);

    // 收到 Codex 实时推送后立即更新配额
    now += 5000;
    service.updateCodexRateLimits({
      rateLimits: {
        limitId: "codex",
        primary: { usedPercent: 30, windowDurationMins: 43200, resetsAt: 1799745952 },
        secondary: null,
        planType: "free",
      },
    });
    const updated = service.snapshot();
    const updatedCodex = updated.providers?.find((p) => p.providerId === "codex");
    expect(updatedCodex?.groups[0]?.buckets[0]?.remainingFraction).toBeCloseTo(0.7, 4);
    expect(updatedCodex?.fetchedAt).toBe(now);
  });

  it("自动识别并更新 Antigravity 套餐标签（含冷启动缓存与运行时更新）", async () => {
    expect(
      extractAgyPlanLabelFromMeta({
        antigravity: { tier: { id: "g1-ultra-tier", name: "Google AI Ultra" } },
      }),
    ).toBe("Ultra");
    expect(
      extractAgyPlanLabelFromMeta({
        antigravity: { tier: { id: "g1-pro-tier", name: "Google AI Pro" } },
      }),
    ).toBe("Pro");
    expect(
      extractAgyPlanLabelFromMeta({
        antigravity: { tier: { id: "standard-tier", name: "Google AI Individual" } },
      }),
    ).toBe("Individual");
    expect(extractAgyPlanLabelFromMeta(undefined)).toBeUndefined();

    const service = new UsageQuotaService({
      initialAgyPlanLabel: "Ultra",
      execQuota: async () => sampleJson,
    });

    await service.refresh();
    expect(service.snapshot().planLabel).toBe("Ultra");
    expect(service.snapshot().providers?.[0]?.planLabel).toBe("Ultra");

    service.updateAgyPlanLabel("Pro");
    expect(service.snapshot().planLabel).toBe("Pro");
    expect(service.snapshot().providers?.[0]?.planLabel).toBe("Pro");
  });

  it("冷启动无缓存时在刷新 Antigravity 配额期间自动触发一次套餐探测并推送更新", async () => {
    let probeCalls = 0;
    const snapshots: string[] = [];
    const service = new UsageQuotaService({
      execQuota: async () => sampleJson,
      probeAgyPlanLabel: async () => {
        probeCalls += 1;
        return "Ultra";
      },
    });
    service.subscribe((snap) => {
      if (snap.planLabel) snapshots.push(snap.planLabel);
    });

    await service.refresh();
    await Promise.resolve();
    expect(probeCalls).toBe(1);
    expect(service.snapshot().planLabel).toBe("Ultra");
    expect(service.snapshot().providers?.[0]?.planLabel).toBe("Ultra");
    expect(snapshots).toContain("Ultra");

    // 本次运行已校验通过后，再次刷新不重复探测。
    await service.refresh();
    expect(probeCalls).toBe(1);
  });

  it("解析 Grok Build _x.ai/billing 载荷（周周期套餐、月周期与预付余额）", () => {
    const weekly = parseGrokBilling({
      config: {
        creditUsagePercent: 46.0,
        currentPeriod: {
          type: "USAGE_PERIOD_TYPE_WEEKLY",
          start: "2026-12-08T07:35:21.446+00:00",
          end: "2026-12-15T07:35:21.446+00:00",
        },
        prepaidBalance: { val: 0 },
        isUnifiedBillingUser: true,
      },
      subscription_tier: "SuperGrok Lite",
    });
    expect(weekly.planLabel).toBe("SuperGrok Lite");
    expect(weekly.prepaidBalanceUsd).toBeUndefined();
    expect(weekly.groups).toHaveLength(1);
    expect(weekly.groups[0]?.name).toBe("Grok");
    expect(weekly.groups[0]?.buckets[0]).toEqual({
      id: "grok-credit-10080m",
      name: "Weekly Limit",
      window: "weekly",
      windowDurationMins: 10080,
      remainingFraction: 0.54,
      resetTime: "2026-12-15T07:35:21.446Z",
    });

    const monthly = parseGrokBilling({
      config: {
        creditUsagePercent: 25,
        currentPeriod: {
          type: "USAGE_PERIOD_TYPE_MONTHLY",
          start: "2026-12-01T00:00:00Z",
          end: "2026-12-31T00:00:00Z",
        },
        prepaidBalance: { val: 1250 },
      },
      subscription_tier: "SuperGrok Heavy",
    });
    expect(monthly.planLabel).toBe("SuperGrok Heavy");
    expect(monthly.prepaidBalanceUsd).toBe(12.5);
    expect(monthly.groups[0]?.buckets[0]).toEqual({
      id: "grok-credit-43200m",
      name: "Monthly Limit",
      window: "custom",
      windowDurationMins: 43200,
      remainingFraction: 0.75,
      resetTime: "2026-12-31T00:00:00.000Z",
    });
  });

  it("多 Agent 模式下并行拉取 Grok Build 配额，并优先复用在线长连接", async () => {
    let liveCalls = 0;
    const service = new UsageQuotaService({
      getEnabledProviders: async () => ["agy", "grok"],
      execQuota: async () => sampleJson,
      readGrokBilling: async () => {
        liveCalls += 1;
        return {
          config: {
            creditUsagePercent: 46,
            currentPeriod: {
              type: "USAGE_PERIOD_TYPE_WEEKLY",
              start: "2026-12-08T07:35:21.446+00:00",
              end: "2026-12-15T07:35:21.446+00:00",
            },
            prepaidBalance: { val: 500 },
          },
          subscription_tier: "SuperGrok Lite",
        };
      },
    });

    const snap = await service.refresh();
    expect(liveCalls).toBe(1);
    const grok = snap.providers?.find((p) => p.providerId === "grok");
    expect(grok?.name).toBe("Grok Build");
    expect(grok?.planLabel).toBe("SuperGrok Lite");
    expect(grok?.prepaidBalanceUsd).toBe(5);
    expect(grok?.groups[0]?.buckets[0]?.remainingFraction).toBeCloseTo(0.54, 4);
  });

  it("Grok Build 配额拉取遇到未登录与超时错误时映射为可读提示", async () => {
    const authService = new UsageQuotaService({
      getEnabledProviders: async () => ["grok"],
      execGrokQuota: async () => {
        throw new Error("HTTP 401 unauthorized");
      },
    });
    const authSnap = await authService.refresh();
    expect(authSnap.providers?.[0]?.error).toContain("grok login");

    const timeoutService = new UsageQuotaService({
      getEnabledProviders: async () => ["grok"],
      execGrokQuota: async () => {
        throw new Error("Timed out fetching Grok Build billing");
      },
    });
    const timeoutSnap = await timeoutService.refresh();
    expect(timeoutSnap.providers?.[0]?.error).toContain("超时");
  });

  it("识别 DeepSeek 官方域名并解析 /user/balance 余额响应", () => {
    expect(isOfficialDeepSeekBaseUrl("https://api.deepseek.com")).toBe(true);
    expect(isOfficialDeepSeekBaseUrl("https://api.deepseek.com/")).toBe(true);
    expect(isOfficialDeepSeekBaseUrl("https://api.deepseek.com/v1")).toBe(true);
    expect(isOfficialDeepSeekBaseUrl("https://api.deepseek.com/v1/")).toBe(true);
    expect(isOfficialDeepSeekBaseUrl("http://api.deepseek.com")).toBe(false);
    expect(isOfficialDeepSeekBaseUrl("https://proxy.example.com/v1")).toBe(false);
    expect(isOfficialDeepSeekBaseUrl("https://api.deepseek.com/custom")).toBe(false);
    expect(isOfficialDeepSeekBaseUrl("not-a-url")).toBe(false);

    const parsed = parseDeepSeekBalance({
      is_available: true,
      balance_infos: [
        {
          currency: "CNY",
          total_balance: "36.73",
          granted_balance: "0.00",
          topped_up_balance: "36.73",
        },
        {
          currency: "usd",
          total_balance: "5.20",
          granted_balance: "1.20",
          topped_up_balance: "4.00",
        },
      ],
    });
    expect(parsed.balanceAvailable).toBe(true);
    expect(parsed.balances).toEqual([
      {
        currency: "CNY",
        totalBalance: 36.73,
        grantedBalance: 0,
        toppedUpBalance: 36.73,
      },
      {
        currency: "USD",
        totalBalance: 5.2,
        grantedBalance: 1.2,
        toppedUpBalance: 4,
      },
    ]);

    const emptyParsed = parseDeepSeekBalance({
      is_available: false,
      balance_infos: [],
    });
    expect(emptyParsed.balanceAvailable).toBe(false);
    expect(emptyParsed.balances).toEqual([]);

    expect(() => parseDeepSeekBalance({ is_available: true })).toThrow(/格式异常|Unexpected/);
  });

  it("启用 DeepSeek 时直连官方 /user/balance 并在清除密钥后自动移除", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    try {
      let enabled: Array<"agy" | "deepseek"> = ["agy", "deepseek"];
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            is_available: true,
            balance_infos: [
              {
                currency: "CNY",
                total_balance: "36.73",
                granted_balance: "0.00",
                topped_up_balance: "36.73",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      const service = new UsageQuotaService({
        getEnabledProviders: async () => enabled,
        execQuota: async () => sampleJson,
        getDeepSeekCredentials: async () => ({
          baseURL: "https://api.deepseek.com",
          apiKey: "sk-test-deepseek",
        }),
      });

      const snap = await service.refresh();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe("https://api.deepseek.com/user/balance");
      expect((init?.headers as Record<string, string>)?.Authorization).toBe(
        "Bearer sk-test-deepseek",
      );

      const deepseek = snap.providers?.find((p) => p.providerId === "deepseek");
      expect(deepseek?.name).toBe("DeepSeek");
      expect(deepseek?.balanceAvailable).toBe(true);
      expect(deepseek?.balances).toEqual([
        {
          currency: "CNY",
          totalBalance: 36.73,
          grantedBalance: 0,
          toppedUpBalance: 36.73,
        },
      ]);

      // 401 时映射为可读的 API Key 失效提示
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Authentication Fails" } }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const authFailedSnap = await service.refresh();
      const failedDeepSeek = authFailedSnap.providers?.find((p) => p.providerId === "deepseek");
      expect(failedDeepSeek?.error).toContain("API Key");
      // 刷新失败时仍保留上次成功的余额缓存
      expect(failedDeepSeek?.balances?.[0]?.totalBalance).toBe(36.73);

      // 清除 Key 后不再出现在菜单栏列表中
      enabled = ["agy"];
      const afterClear = await service.refresh();
      expect(afterClear.providers?.some((p) => p.providerId === "deepseek")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
