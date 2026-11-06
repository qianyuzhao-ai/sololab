import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { KIND_OPTIONS } from "../lib/provider-labels.ts";
import { ProviderOption } from "./provider-option.tsx";
import { RadioGroup } from "./ui/radio-group.tsx";

const meta = {
  title: "组件/ProviderOption 厂商卡片",
  component: ProviderOption,
  render: (args) => (
    <RadioGroup value={args.selected ? args.kind : ""} aria-label="厂商">
      <ProviderOption {...args} />
    </RadioGroup>
  ),
  args: { name: "DeepSeek", kind: "deepseek", selected: false, onSelect: () => {} },
} satisfies Meta<typeof ProviderOption>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 四个一排，点一下切换选中。 */
export const Group: Story = {
  render: function Render() {
    const [kind, setKind] = useState("openai_compatible");
    return (
      <RadioGroup value={kind} aria-label="厂商" className="flex w-120 gap-4">
        {KIND_OPTIONS.map((o) => (
          <ProviderOption
            key={o.kind}
            name={o.label}
            kind={o.kind}
            selected={kind === o.kind}
            onSelect={() => setKind(o.kind)}
          />
        ))}
      </RadioGroup>
    );
  },
};

export const Disabled: Story = { args: { disabled: true } };
