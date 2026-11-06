import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../../components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../components/ui/dialog.tsx";

const meta = { title: "shadcn/Dialog 对话框", component: Dialog } satisfies Meta<typeof Dialog>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({ open, showCloseButton = true }: { open?: boolean; showCloseButton?: boolean }) {
  return (
    <Dialog defaultOpen={open}>
      <DialogTrigger asChild>
        <Button>打开对话框</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={showCloseButton}>
        <DialogHeader>
          <DialogTitle>项目设置</DialogTitle>
          <DialogDescription>更新项目设置，完成后保存。</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">取消</Button>
          </DialogClose>
          <Button>保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export const Default: Story = { render: () => <Example /> };
export const Open: Story = { render: () => <Example open /> };
export const WithoutClose: Story = { render: () => <Example open showCloseButton={false} /> };
