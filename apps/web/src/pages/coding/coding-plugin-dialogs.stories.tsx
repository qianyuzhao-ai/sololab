import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { AddMcpDialog, CreateSkillDialog, RemoveMcpDialog } from "./coding-plugin-dialogs.tsx";

const meta = {
  title: "Coding/插件/弹窗",
  component: AddMcpDialog,
  args: { open: true, onOpenChange: fn(), existing: ["github"], onSubmit: fn(async () => {}) },
} satisfies Meta<typeof AddMcpDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** 添加 MCP：默认是本机命令，可以切到远程。名字填 github 会提示重名。 */
export const AddMcp: Story = {};
/** 提交时 Codex 报错（比如 config.toml 被别处改过），错误显示在表单里，弹窗不关。 */
export const AddMcpFails: Story = {
  args: {
    onSubmit: fn(async () => {
      throw new Error("配置文件被别处改过了，请重新打开再试。");
    }),
  },
};
export const CreateSkill: Story = {
  render: () => <CreateSkillDialog open onOpenChange={fn()} onSubmit={fn(async () => {})} />,
};
export const RemoveMcp: Story = {
  render: () => <RemoveMcpDialog name="github" onOpenChange={fn()} onConfirm={fn()} />,
};
