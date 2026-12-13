import type { QuotaSnapshot, UsageSettings } from "@sololab/desktop/api";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { TrayUsagePanel } from "./tray-usage-page.tsx";

const NOW_MS = Date.parse("2026-12-13T05:00:00.000Z");

const defaultSettings: UsageSettings = {
  menuBarEnabled: true,
  subscriptionTier: "ultra",
};

const sampleQuota: QuotaSnapshot = {
  fetchedAt: NOW_MS - 30_000,
  syncing: false,
  groups: [
    {
      name: "Gemini Models",
      buckets: [
        {
          id: "gemini-5h",
          name: "Five Hour Limit Remaining",
          window: "5h",
          remainingFraction: 0.99,
          resetTime: new Date(NOW_MS + 57 * 60 * 1000).toISOString(),
        },
        {
          id: "gemini-weekly",
          name: "Weekly Limit Remaining",
          window: "weekly",
          remainingFraction: 0.02,
          resetTime: new Date(NOW_MS + (9 * 60 + 8) * 60 * 1000).toISOString(),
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
          remainingFraction: 1,
          resetTime: null,
        },
        {
          id: "3p-weekly",
          name: "Weekly Limit Remaining",
          window: "weekly",
          remainingFraction: 0.61,
          resetTime: new Date(NOW_MS + (2 * 24 * 60 + 14 * 60) * 60 * 1000).toISOString(),
        },
      ],
    },
  ],
};

const meta: Meta<typeof TrayUsagePanel> = {
  title: "Tray/UsagePopover",
  component: TrayUsagePanel,
  parameters: {
    layout: "centered",
  },
  args: {
    quota: sampleQuota,
    settings: defaultSettings,
    nowMs: NOW_MS,
    desktopEnabled: true,
    onOpenDetails: () => {},
    onScreenshot: () => {},
    onRefresh: () => {},
  },
  decorators: [
    (Story) => (
      <div className="w-[320px] overflow-hidden rounded-2xl border border-border shadow-elevation-floating">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof TrayUsagePanel>;

export const Default: Story = {};

export const SyncingWithCachedWarning: Story = {
  args: {
    quota: {
      ...sampleQuota,
      syncing: true,
      error: "获取 Antigravity 配额超时，请稍后重试",
    },
  },
};

export const EmptyLoading: Story = {
  args: {
    quota: null,
  },
};

export const WithCodex: Story = {
  args: {
    quota: {
      ...sampleQuota,
      providers: [
        {
          providerId: "agy",
          name: "Antigravity",
          groups: sampleQuota.groups,
          fetchedAt: sampleQuota.fetchedAt,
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
                  remainingFraction: 0.92,
                  resetTime: new Date(NOW_MS + 18 * 24 * 60 * 60 * 1000).toISOString(),
                },
              ],
            },
          ],
          fetchedAt: sampleQuota.fetchedAt,
          syncing: false,
        },
      ],
    },
  },
};
