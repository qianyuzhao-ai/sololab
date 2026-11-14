import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Composer, type ComposerProps } from "./composer.tsx";

function Demo(props: Partial<ComposerProps>) {
  const [value, setValue] = useState(props.value ?? "");
  return (
    <Composer
      value={value}
      onChange={setValue}
      onSend={() => setValue("")}
      onStop={() => {}}
      generating={false}
      placeholder="给 管家 发消息"
      {...props}
    />
  );
}

const meta = {
  title: "组件/Composer 输入框",
  component: Composer,
  args: {
    value: "",
    onChange: () => {},
    onSend: () => {},
    onStop: () => {},
    generating: false,
  },
  decorators: [(Story) => <div className="w-[720px]">{Story()}</div>],
} satisfies Meta<typeof Composer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 空的时候发送键是灰的。能真的输入：Enter 发送，Shift+Enter 换行。 */
export const Empty: Story = { render: () => <Demo /> };

export const Typing: Story = {
  render: () => <Demo value="帮我把周报再精简一下，控制在 200 字以内" />,
};

/** agent 正在回复：主按钮变成停止。 */
export const Responding: Story = { render: () => <Demo generating /> };

/** 多行：往上长，最高 192 后滚动。 */
export const Multiline: Story = {
  render: () => <Demo value={"第一行\n第二行\n第三行\n第四行\n第五行"} />,
};

export const Disabled: Story = { render: () => <Demo disabled /> };

export const DropFiles: Story = {
  render: () => {
    const [names, setNames] = useState<string[]>([]);
    return (
      <div className="flex flex-col gap-2">
        <Demo variant="coding" onFilesDrop={(files) => setNames(files.map((file) => file.name))} />
        <output>{names.join("、")}</output>
      </div>
    );
  },
};
