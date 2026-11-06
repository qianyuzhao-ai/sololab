import type { Meta, StoryObj } from "@storybook/react-vite";
import { Check } from "lucide-react";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "../../components/ui/avatar.tsx";

const meta = { title: "shadcn/Avatar 头像", component: Avatar } satisfies Meta<typeof Avatar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-col gap-6">
      {(["sm", "default", "lg"] as const).map((size) => (
        <div key={size} className="flex items-center gap-4">
          <Avatar size={size}>
            <AvatarImage src="/avatars/shadcn-demo.jpg" alt="shadcn 公开示例头像" />
            <AvatarFallback>SC</AvatarFallback>
          </Avatar>
          <Avatar size={size}>
            <AvatarFallback>HG</AvatarFallback>
          </Avatar>
          <Avatar size={size}>
            <AvatarFallback>HG</AvatarFallback>
            <AvatarBadge>
              <Check />
            </AvatarBadge>
          </Avatar>
        </div>
      ))}
    </div>
  ),
};
export const Group: Story = {
  render: () => (
    <AvatarGroup>
      <Avatar>
        <AvatarImage src="/avatars/shadcn-demo.jpg" alt="shadcn 公开示例头像" />
        <AvatarFallback>SC</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarFallback>HG</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarFallback>AI</AvatarFallback>
      </Avatar>
      <AvatarGroupCount>+3</AvatarGroupCount>
    </AvatarGroup>
  ),
};
