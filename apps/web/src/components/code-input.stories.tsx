import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { CodeInput, type CodeInputProps } from "./code-input.tsx";

/** 带状态的包装，在 Storybook 里能真的输入。 */
function Controlled(props: Omit<CodeInputProps, "onChange"> & { onChange?: never }) {
  const [value, setValue] = useState(props.value);
  return <CodeInput {...props} value={value} onChange={setValue} />;
}

const meta = {
  title: "组件/CodeInput 验证码输入",
  component: CodeInput,
  args: { value: "", onChange: () => {}, state: "default", autoFocus: true },
  argTypes: { state: { control: "inline-radio", options: ["default", "error", "expired"] } },
  render: (args) => <Controlled {...args} onChange={undefined} />,
} satisfies Meta<typeof CodeInput>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 点一下就能输入，也可以直接粘贴「482 916」。 */
export const Playground: Story = {};

export const Typing: Story = { args: { value: "482" } };

export const ErrorState: Story = { args: { value: "482916", state: "error", autoFocus: false } };

export const Expired: Story = { args: { value: "482916", state: "expired", autoFocus: false } };
