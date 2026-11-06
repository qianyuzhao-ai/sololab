import type { Meta, StoryObj } from "@storybook/react-vite";
import { File, X } from "lucide-react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "../../components/ui/attachment.tsx";

const meta = { title: "shadcn/Attachment 附件", component: Attachment } satisfies Meta<
  typeof Attachment
>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  orientation = "horizontal",
  image = false,
}: {
  orientation?: "horizontal" | "vertical";
  image?: boolean;
}) {
  return (
    <div className="flex items-start gap-6">
      {(["default", "sm", "xs"] as const).map((size) => (
        <Attachment key={size} size={size} orientation={orientation}>
          <AttachmentMedia variant={image ? "image" : "icon"}>
            {image ? <img src="/avatars/shadcn-demo.jpg" alt="头像附件" /> : <File />}
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>文件.pdf</AttachmentTitle>
            <AttachmentDescription>24 KB</AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            <AttachmentAction aria-label="移除">
              <X />
            </AttachmentAction>
          </AttachmentActions>
        </Attachment>
      ))}
    </div>
  );
}
export const Sizes: Story = { render: () => <Example /> };
export const Vertical: Story = { render: () => <Example orientation="vertical" /> };
export const Images: Story = { render: () => <Example image /> };
export const VerticalImages: Story = { render: () => <Example image orientation="vertical" /> };
export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {(["idle", "uploading", "processing", "error", "done"] as const).map((state) => (
        <Attachment key={state} state={state}>
          <AttachmentMedia>
            <File />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>文件.pdf</AttachmentTitle>
            <AttachmentDescription>{state}</AttachmentDescription>
          </AttachmentContent>
        </Attachment>
      ))}
    </div>
  ),
};
