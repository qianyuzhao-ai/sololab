import type { Meta, StoryObj } from "@storybook/react-vite";
import { AuthButton } from "./auth-button.tsx";

const meta = {
  title: "组件/AuthButton 登录方式按钮",
  component: AuthButton,
  args: { provider: "apple" },
  argTypes: { provider: { control: "inline-radio", options: ["apple", "google", "email"] } },
  decorators: [(Story) => <div className="w-[360px]">{Story()}</div>],
} satisfies Meta<typeof AuthButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** 三种登录方式，最后一个是禁用态（登录页上 Apple、Google 还没接，先禁用）。 */
export const All: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <AuthButton provider="apple" />
      <AuthButton provider="google" />
      <AuthButton provider="email" />
      <AuthButton provider="apple" disabled />
    </div>
  ),
};
