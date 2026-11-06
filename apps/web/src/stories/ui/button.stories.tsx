import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";

/**
 * shadcn/ui 的 Button，原样从 components/ui 引进来。
 * 这一页把所有变体、尺寸、状态都摆出来，Figma 里的 Button 组件就照着这一页画。
 */
const meta = {
  title: "shadcn/Button 按钮",
  component: Button,
  args: { children: "按钮" },
  argTypes: {
    variant: {
      control: "inline-radio",
      options: ["default", "secondary", "outline", "ghost", "destructive", "link"],
    },
    size: {
      control: "inline-radio",
      options: ["xs", "sm", "default", "lg", "icon-xs", "icon-sm", "icon", "icon-lg"],
    },
    disabled: { control: "boolean" },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

const variants = ["default", "secondary", "outline", "ghost", "destructive", "link"] as const;
const sizes = ["xs", "sm", "default", "lg"] as const;
const iconSizes = ["icon-xs", "icon-sm", "icon", "icon-lg"] as const;

/** 单个按钮，可以在下方控制面板里切换。 */
export const Playground: Story = {};

/** 6 种样式 × 4 种尺寸。 */
export const Variants: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {variants.map((variant) => (
        <div key={variant} className="flex items-center gap-3">
          <span className="w-24 text-xs text-muted-foreground">{variant}</span>
          {sizes.map((size) => (
            <Button key={size} variant={variant} size={size}>
              按钮
            </Button>
          ))}
        </div>
      ))}
    </div>
  ),
};

/** 带图标：左图标、右图标、只有图标（4 种尺寸）。 */
export const WithIcons: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Button>
          <Plus data-icon="inline-start" />
          新建 agent
        </Button>
        <Button variant="outline">
          下一步
          <ArrowRight data-icon="inline-end" />
        </Button>
        <Button variant="destructive">
          <Trash2 data-icon="inline-start" />
          删除
        </Button>
      </div>
      <div className="flex items-center gap-3">
        {iconSizes.map((size) => (
          <Button key={size} size={size} variant="outline" aria-label="新建">
            <Plus />
          </Button>
        ))}
      </div>
    </div>
  ),
};

/** 不可用：每种样式各一个。 */
export const Disabled: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      {variants.map((variant) => (
        <Button key={variant} variant={variant} disabled>
          按钮
        </Button>
      ))}
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      {variants.map((variant) => (
        <Button key={variant} variant={variant} aria-invalid>
          按钮
        </Button>
      ))}
    </div>
  ),
};

export const IconSizes: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {variants.map((variant) => (
        <div key={variant} className="flex items-center gap-3">
          <span className="w-24 text-xs text-muted-foreground">{variant}</span>
          {iconSizes.map((size) => (
            <Button key={size} variant={variant} size={size} aria-label="新建">
              <Plus />
            </Button>
          ))}
        </div>
      ))}
    </div>
  ),
};
