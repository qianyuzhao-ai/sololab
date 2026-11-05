import type { Meta, StoryObj } from "@storybook/react-vite";
import { KIND_OPTIONS } from "../lib/provider-labels.ts";
import { ProviderLogo } from "./provider-logo.tsx";

const meta = {
  title: "组件/ProviderLogo 厂商标志",
  component: ProviderLogo,
  args: { kind: "openai", size: "md" },
  argTypes: {
    kind: { control: "inline-radio", options: KIND_OPTIONS.map((o) => o.kind) },
    size: { control: "inline-radio", options: ["md", "lg"] },
  },
} satisfies Meta<typeof ProviderLogo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** 四个厂商，两种尺寸。中转站写「自定义」。 */
export const All: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {(["md", "lg"] as const).map((size) => (
        <div key={size} className="flex gap-3">
          {KIND_OPTIONS.map((o) => (
            <ProviderLogo key={o.kind} kind={o.kind} size={size} />
          ))}
        </div>
      ))}
    </div>
  ),
};
