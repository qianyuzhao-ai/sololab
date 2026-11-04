import type { Meta, StoryObj } from "@storybook/react-vite";
import { ConnectionBanner } from "./connection-banner.tsx";

const meta = {
  title: "组件/ConnectionBanner 连接提示",
  component: ConnectionBanner,
  args: { status: { kind: "disconnected", retryInMs: 2000 } },
} satisfies Meta<typeof ConnectionBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reconnecting: Story = {};

export const Outdated: Story = { args: { status: { kind: "upgrade_required", minProtocol: 2 } } };

/** 连着的时候什么都不显示。 */
export const Connected: Story = { args: { status: { kind: "ready", protocol: 1, rttMs: 12 } } };
