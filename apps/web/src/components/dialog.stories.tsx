import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "./button.tsx";
import { Dialog, type DialogProps } from "./dialog.tsx";
import { TextField } from "./text-field.tsx";

/** 带开关状态的包装，在 Storybook 里能真的开关。 */
function Demo(props: Omit<DialogProps, "open" | "onOpenChange">) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button onClick={() => setOpen(true)}>打开</Button>
      <Dialog {...props} open={open} onOpenChange={setOpen} />
    </>
  );
}

const meta = {
  title: "组件/Dialog 对话框",
  component: Dialog,
  args: { open: true, onOpenChange: () => {}, title: "编辑 中转站", children: null },
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 表单对话框，宽 520。 */
export const Form: Story = {
  render: () => (
    <Demo
      title="编辑 中转站"
      footer={
        <>
          <span className="flex-1 text-status-failed">删除这个 Provider</span>
          <Button variant="secondary">测试连接</Button>
          <Button>保存</Button>
        </>
      }
    >
      <TextField label="名称" defaultValue="中转站" />
      <TextField label="Base URL" defaultValue="https://api.example-relay.com/v1" />
    </Demo>
  ),
};

/** 确认对话框，宽 420。 */
export const Confirm: Story = {
  render: () => (
    <Demo
      size="s"
      title="删除「中转站」？"
      description="保存的 Key 会一起删掉，没法恢复。"
      footer={
        <div className="ml-auto flex gap-3">
          <Button variant="secondary">取消</Button>
          <Button variant="danger">删除</Button>
        </div>
      }
    >
      {null}
    </Demo>
  ),
};
