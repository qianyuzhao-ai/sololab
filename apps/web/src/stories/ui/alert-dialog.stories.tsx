import type { Meta, StoryObj } from "@storybook/react-vite";
import { TriangleAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";

const meta = { title: "shadcn/Alert Dialog 确认框", component: AlertDialog } satisfies Meta<
  typeof AlertDialog
>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  size = "default",
  media = false,
}: {
  size?: "default" | "sm";
  media?: boolean;
}) {
  return (
    <AlertDialog defaultOpen>
      <AlertDialogContent size={size}>
        <AlertDialogHeader>
          {media && (
            <AlertDialogMedia>
              <TriangleAlert />
            </AlertDialogMedia>
          )}
          <AlertDialogTitle>删除这个项目？</AlertDialogTitle>
          <AlertDialogDescription>
            删除后无法恢复。请确认你已经保存需要的内容。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive">删除</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
export const Default: Story = { render: () => <Example /> };
export const Small: Story = { render: () => <Example size="sm" /> };
export const WithMedia: Story = { render: () => <Example media /> };
export const SmallWithMedia: Story = { render: () => <Example size="sm" media /> };
