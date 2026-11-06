import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowRight, File } from "lucide-react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "../../components/ui/item.tsx";

const meta = { title: "shadcn/Item 列表项", component: Item } satisfies Meta<typeof Item>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({ media = "icon" }: { media?: "icon" | "image" | "none" }) {
  return (
    <div className="flex w-96 flex-col gap-4">
      {(["default", "outline", "muted"] as const).map((variant) => (
        <div key={variant} className="flex flex-col gap-2">
          {(["default", "sm", "xs"] as const).map((size) => (
            <Item key={size} variant={variant} size={size} asChild>
              <a href="#item">
                {media !== "none" && (
                  <ItemMedia variant={media}>
                    {media === "image" ? (
                      <img src="/avatars/shadcn-demo.jpg" alt="图片示例" />
                    ) : (
                      <File />
                    )}
                  </ItemMedia>
                )}
                <ItemContent>
                  <ItemTitle>项目文档</ItemTitle>
                  <ItemDescription>最近更新于今天。</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <ArrowRight className="size-4" />
                </ItemActions>
              </a>
            </Item>
          ))}
        </div>
      ))}
    </div>
  );
}
export const Variants: Story = { render: () => <Example /> };
export const Images: Story = { render: () => <Example media="image" /> };
export const WithoutMedia: Story = { render: () => <Example media="none" /> };
