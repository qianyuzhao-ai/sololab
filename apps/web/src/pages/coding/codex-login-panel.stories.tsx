import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CodexLoginPanel } from "./codex-login-panel.tsx";

const meta = {
  title: "Coding/登录",
  component: CodexLoginPanel,
  args: { busy: false, waiting: false, onChatgpt: fn(), onCancel: fn(), onApiKey: fn() },
} satisfies Meta<typeof CodexLoginPanel>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SignedOut: Story = {};
export const WaitingForBrowser: Story = { args: { waiting: true } };
export const Submitting: Story = { args: { busy: true } };
