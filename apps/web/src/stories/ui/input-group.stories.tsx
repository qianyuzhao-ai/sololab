import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowRight, Search } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "../../components/ui/input-group.tsx";

const meta = { title: "shadcn/Input Group 输入组合", component: InputGroup } satisfies Meta<
  typeof InputGroup
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Alignments: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-6">
      {(["inline-start", "inline-end", "block-start", "block-end"] as const).map((align) => (
        <InputGroup key={align}>
          <InputGroupInput placeholder="输入内容…" aria-label={align} />
          <InputGroupAddon align={align}>
            <Search />
            <InputGroupText>搜索</InputGroupText>
            <InputGroupButton size="icon-xs" aria-label="提交">
              <ArrowRight />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ))}
    </div>
  ),
};

export const States: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-4">
      {(["default", "invalid", "disabled"] as const).map((state) => (
        <InputGroup key={state}>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            placeholder="输入内容…"
            aria-label={state}
            disabled={state === "disabled"}
            aria-invalid={state === "invalid"}
          />
        </InputGroup>
      ))}
    </div>
  ),
};

export const ButtonSizes: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <InputGroupButton size="xs">提交</InputGroupButton>
      <InputGroupButton size="sm">提交</InputGroupButton>
      <InputGroupButton size="icon-xs" aria-label="提交">
        <ArrowRight />
      </InputGroupButton>
      <InputGroupButton size="icon-sm" aria-label="提交">
        <ArrowRight />
      </InputGroupButton>
    </div>
  ),
};
