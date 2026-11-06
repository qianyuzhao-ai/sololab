import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Dialog, type DialogProps } from "./dialog.tsx";
import { TextField } from "./text-field.tsx";
import { Button } from "./ui/button.tsx";

/** 带开关状态的包装，在 Storybook 里能真的开关。 */
function Demo(props: Omit<DialogProps, "open" | "onOpenChange">) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button onClick={() => setOpen(true)} type="button">
        打开
      </Button>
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
          <Button variant="outline" type="button">
            测试连接
          </Button>
          <Button type="button">保存</Button>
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
          <Button variant="outline" type="button">
            取消
          </Button>
          <Button variant="destructive" type="button">
            删除
          </Button>
        </div>
      }
    >
      {null}
    </Demo>
  ),
};

export const Settings: Story = {
  render: () => (
    <Demo
      size="l"
      title="设置"
      sidebar={
        <nav aria-label="设置" className="flex shrink-0 flex-col gap-2 bg-sidebar p-6 sm:w-60">
          <h2 className="m-0 pb-3 text-2xl font-semibold">设置</h2>
          <Button variant="outline" type="button">
            关于你
          </Button>
          <Button variant="ghost" type="button">
            模型 Provider
          </Button>
        </nav>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto bg-background p-8 sm:p-16">
        <h1 className="m-0 text-2xl font-semibold">关于你</h1>
        <TextField label="怎么称呼你" defaultValue="Hugo" />
        <Button onClick={() => {}} type="button">
          保存
        </Button>
      </div>
    </Demo>
  ),
};
