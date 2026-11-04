import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button.tsx";

const meta = {
  title: "组件/Button 按钮",
  component: Button,
  args: { children: "发送验证码", variant: "primary" },
  argTypes: {
    variant: { control: "inline-radio", options: ["primary", "secondary", "ghost", "danger"] },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** 四种样式，各带禁用态。 */
export const Variants: Story = {
  render: () => (
    <div className="grid grid-cols-[repeat(2,max-content)] gap-3">
      {(["primary", "secondary", "ghost", "danger"] as const).map((v) => (
        <div key={v} className="contents">
          <Button variant={v}>{v === "danger" ? "删除" : "按钮"}</Button>
          <Button variant={v} disabled>
            {v === "danger" ? "删除" : "按钮"}
          </Button>
        </div>
      ))}
    </div>
  ),
};

/** 表单底部撑满的主按钮，提交中。 */
export const BlockLoading: Story = {
  args: { block: true, loading: true, children: "发送中" },
  decorators: [(Story) => <div className="w-[360px]">{Story()}</div>],
};
