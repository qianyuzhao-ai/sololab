import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowRight, Check } from "lucide-react";
import { Badge } from "../../components/ui/badge.tsx";

const meta = {
  title: "shadcn/Badge 标签",
  component: Badge,
  args: { children: "标签" },
} satisfies Meta<typeof Badge>;
export default meta;
type Story = StoryObj<typeof meta>;

const variants = ["default", "secondary", "destructive", "outline", "ghost", "link"] as const;

export const Variants: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      {variants.map((variant) => (
        <Badge key={variant} variant={variant}>
          标签
        </Badge>
      ))}
    </div>
  ),
};

export const Links: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      {variants.map((variant) => (
        <Badge key={variant} variant={variant} asChild>
          <a href="#badge">查看标签</a>
        </Badge>
      ))}
    </div>
  ),
};

export const WithIcons: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Badge>
        <Check data-icon="inline-start" />
        已完成
      </Badge>
      <Badge variant="outline">
        详情
        <ArrowRight data-icon="inline-end" />
      </Badge>
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      {variants.map((variant) => (
        <Badge key={variant} variant={variant} aria-invalid>
          标签
        </Badge>
      ))}
    </div>
  ),
};
