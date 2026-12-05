import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ImagePreviewDialog } from "./image-preview-dialog.tsx";
import { Button } from "./ui/button.tsx";

const sampleImage =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1f2937"/><stop offset="100%" stop-color="#4f46e5"/></linearGradient></defs>' +
      '<rect width="960" height="540" rx="24" fill="url(#g)"/>' +
      '<circle cx="240" cy="240" r="110" fill="#ffffff22"/>' +
      '<rect x="390" y="165" width="390" height="36" rx="10" fill="#ffffffcc"/>' +
      '<rect x="390" y="225" width="290" height="24" rx="8" fill="#ffffff88"/>' +
      '<rect x="390" y="270" width="330" height="24" rx="8" fill="#ffffff66"/>' +
      "</svg>",
  );

const meta = {
  title: "通用组件/ImagePreviewDialog 图片预览",
  component: ImagePreviewDialog,
  args: {
    open: true,
    onOpenChange: () => {},
    src: sampleImage,
    alt: "界面截图预览",
  },
} satisfies Meta<typeof ImagePreviewDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenByDefault: Story = {};

export const InteractiveTrigger: Story = {
  render: () => {
    const [open, setOpen] = useState(false);
    return (
      <div className="p-4">
        <Button onClick={() => setOpen(true)}>点击预览图片</Button>
        <ImagePreviewDialog
          open={open}
          onOpenChange={setOpen}
          src={sampleImage}
          alt="界面截图预览"
        />
      </div>
    );
  },
};
