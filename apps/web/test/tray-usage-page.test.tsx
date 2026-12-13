// @vitest-environment jsdom
import type { DesktopApi, QuotaSnapshot, UsageEvent } from "@sololab/desktop/api";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrayUsagePage } from "../src/pages/tray/tray-usage-page.tsx";

const hoisted = vi.hoisted(() => {
  const listeners = new Set<(event: UsageEvent) => void>();
  const getQuota = vi.fn<() => Promise<QuotaSnapshot>>();
  const refreshQuota = vi.fn<() => Promise<QuotaSnapshot>>();
  const resizeTray = vi.fn<(height: number) => Promise<void>>();
  const openDetails = vi.fn<() => Promise<void>>();
  const startScreenshot = vi.fn<() => Promise<void>>();

  const mockDesktop = {
    usage: {
      getQuota,
      refreshQuota,
      resizeTray,
      openDetails,
      onEvent: vi.fn((listener: (event: UsageEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }),
    },
    screenshot: {
      start: startScreenshot,
    },
  } as unknown as DesktopApi;

  return {
    listeners,
    getQuota,
    refreshQuota,
    resizeTray,
    openDetails,
    startScreenshot,
    mockDesktop,
  };
});

vi.mock("../src/lib/platform.ts", () => ({
  isDesktop: true,
  desktop: () => hoisted.mockDesktop,
}));

function makeSnapshot(overrides: Partial<QuotaSnapshot> = {}): QuotaSnapshot {
  return {
    groups: [
      {
        name: "Gemini Models",
        buckets: [
          {
            id: "gemini-5h",
            name: "Five Hour Limit Remaining",
            window: "5h",
            remainingFraction: 0.7,
            resetTime: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          },
        ],
      },
    ],
    fetchedAt: 1000,
    syncing: false,
    ...overrides,
  };
}

describe("TrayUsagePage", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      },
    );
    hoisted.listeners.clear();
    hoisted.getQuota.mockReset();
    hoisted.refreshQuota.mockReset();
    hoisted.resizeTray.mockReset();
    hoisted.openDetails.mockReset();
    hoisted.startScreenshot.mockReset();
    hoisted.resizeTray.mockResolvedValue(undefined);

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  it("已有缓存分组且刷新失败时，同时保留配额与失败提示条", async () => {
    hoisted.getQuota.mockResolvedValue(
      makeSnapshot({
        error: "获取 Antigravity 配额超时，请稍后重试",
      }),
    );

    await act(async () => {
      root.render(<TrayUsagePage />);
      await Promise.resolve();
    });

    expect(host.textContent).toContain("Gemini·5h");
    expect(host.textContent).toContain("70%");
    expect(host.textContent).toContain(
      "刷新失败，当前显示上次缓存：获取 Antigravity 配额超时，请稍后重试",
    );
  });

  it("点击立即刷新会调用 refreshQuota 并直接用返回值更新界面", async () => {
    hoisted.getQuota.mockResolvedValue(makeSnapshot({ fetchedAt: 1000 }));
    hoisted.refreshQuota.mockResolvedValue(
      makeSnapshot({
        fetchedAt: 2000,
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              {
                id: "gemini-5h",
                name: "Five Hour Limit Remaining",
                window: "5h",
                remainingFraction: 0.96,
                resetTime: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
              },
            ],
          },
        ],
      }),
    );

    await act(async () => {
      root.render(<TrayUsagePage />);
      await Promise.resolve();
    });

    expect(host.textContent).toContain("70%");

    const refreshButton = Array.from(host.querySelectorAll("button")).find(
      (btn) => btn.getAttribute("aria-label") === "立即刷新",
    );
    expect(refreshButton).toBeTruthy();

    await act(async () => {
      refreshButton?.click();
      await Promise.resolve();
    });

    expect(hoisted.refreshQuota).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("96%");
  });

  it("同 fetchedAt 的 syncing 事件先到时，不会被晚到的 getQuota 覆盖回非同步状态", async () => {
    let resolveGetQuota: ((snapshot: QuotaSnapshot) => void) | undefined;
    hoisted.getQuota.mockImplementation(
      () =>
        new Promise<QuotaSnapshot>((resolve) => {
          resolveGetQuota = resolve;
        }),
    );

    await act(async () => {
      root.render(<TrayUsagePage />);
    });

    await act(async () => {
      for (const listener of hoisted.listeners) {
        listener({
          kind: "quotaUpdated",
          quota: makeSnapshot({ fetchedAt: 1000, syncing: true }),
        });
      }
    });

    expect(host.textContent).toContain("正在同步…");

    await act(async () => {
      resolveGetQuota?.(makeSnapshot({ fetchedAt: 1000, syncing: false }));
      await Promise.resolve();
    });

    expect(host.textContent).toContain("正在同步…");
  });

  it("多 Agent 配额同时展示 Antigravity 与 Codex（含 30d 周期与 Free 套餐标签）", async () => {
    const reset30d = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString();
    hoisted.getQuota.mockResolvedValue({
      groups: [],
      fetchedAt: 2000,
      syncing: false,
      providers: [
        {
          providerId: "agy",
          name: "Antigravity",
          planLabel: "Ultra",
          groups: [
            {
              name: "Gemini Models",
              buckets: [
                {
                  id: "gemini-5h",
                  name: "Five Hour Limit Remaining",
                  window: "5h",
                  windowDurationMins: 300,
                  remainingFraction: 0.85,
                  resetTime: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
                },
              ],
            },
          ],
          fetchedAt: 2000,
          syncing: false,
        },
        {
          providerId: "codex",
          name: "Codex",
          planLabel: "Free",
          groups: [
            {
              name: "Codex",
              buckets: [
                {
                  id: "codex-primary-43200m",
                  name: "Primary Limit",
                  window: "custom",
                  windowDurationMins: 43200,
                  remainingFraction: 1,
                  resetTime: reset30d,
                },
              ],
            },
          ],
          fetchedAt: 2000,
          syncing: false,
        },
      ],
    });

    await act(async () => {
      root.render(<TrayUsagePage />);
      await Promise.resolve();
    });

    expect(host.textContent).toContain("Antigravity");
    expect(host.textContent).toContain("Ultra");
    expect(host.textContent).toContain("Codex");
    expect(host.textContent).toContain("Free");
    expect(host.textContent).toContain("30d");
    expect(host.textContent).toContain("100%");
  });

  it("展示 Grok Build 套餐配额与可选预付余额", async () => {
    const reset7d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    hoisted.getQuota.mockResolvedValue({
      groups: [],
      fetchedAt: 2000,
      syncing: false,
      providers: [
        {
          providerId: "grok",
          name: "Grok Build",
          planLabel: "SuperGrok Lite",
          prepaidBalanceUsd: 12.5,
          groups: [
            {
              name: "Grok",
              buckets: [
                {
                  id: "grok-credit-10080m",
                  name: "Weekly Limit",
                  window: "weekly",
                  windowDurationMins: 10080,
                  remainingFraction: 0.54,
                  resetTime: reset7d,
                },
              ],
            },
          ],
          fetchedAt: 2000,
          syncing: false,
        },
      ],
    });

    await act(async () => {
      root.render(<TrayUsagePage />);
      await Promise.resolve();
    });

    expect(host.textContent).toContain("Grok Build");
    expect(host.textContent).toContain("SuperGrok Lite");
    expect(host.textContent).toContain("Grok·7d");
    expect(host.textContent).toContain("54%");
    expect(host.textContent).toContain("预付余额");
    expect(host.textContent).toContain("$12.50");
  });

  it("以紧凑单行展示 DeepSeek 余额，并过滤零余额币种与展示错误缓存提示", async () => {
    hoisted.getQuota.mockResolvedValue({
      groups: [],
      fetchedAt: 2000,
      syncing: false,
      providers: [
        {
          providerId: "deepseek",
          name: "DeepSeek",
          groups: [],
          balanceAvailable: true,
          balances: [
            {
              currency: "CNY",
              totalBalance: 36.73,
              grantedBalance: 0,
              toppedUpBalance: 36.73,
            },
            {
              currency: "USD",
              totalBalance: 0,
              grantedBalance: 0,
              toppedUpBalance: 0,
            },
          ],
          fetchedAt: 2000,
          syncing: false,
        },
      ],
    });

    await act(async () => {
      root.render(<TrayUsagePage />);
      await Promise.resolve();
    });

    expect(host.textContent).toContain("DeepSeek");
    expect(host.textContent).toContain("余额");
    expect(host.textContent).toContain("¥36.73");
    expect(host.textContent).not.toContain("$0.00");
    const rowWithTooltip = host.querySelector("[title*='¥36.73']");
    expect(rowWithTooltip?.getAttribute("title")).toContain("充值 ¥36.73 · 赠金 ¥0.00");

    // 推送一次带缓存的失败状态，应保留余额并展示告警条
    await act(async () => {
      for (const listener of hoisted.listeners) {
        listener({
          kind: "quotaUpdated",
          quota: {
            groups: [],
            fetchedAt: 2000,
            syncing: false,
            providers: [
              {
                providerId: "deepseek",
                name: "DeepSeek",
                groups: [],
                balanceAvailable: true,
                balances: [
                  {
                    currency: "CNY",
                    totalBalance: 36.73,
                    grantedBalance: 0,
                    toppedUpBalance: 36.73,
                  },
                ],
                error: "获取 DeepSeek 余额超时，请稍后重试",
                fetchedAt: 2000,
                syncing: false,
              },
            ],
          },
        });
      }
    });

    expect(host.textContent).toContain("¥36.73");
    expect(host.textContent).toContain("刷新失败，当前显示上次缓存：获取 DeepSeek 余额超时");
  });
});
