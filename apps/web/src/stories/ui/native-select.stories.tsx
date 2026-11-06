import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "../../components/ui/native-select.tsx";

/**
 * 原生下拉框。底下是浏览器自带的 select，Mac 上弹系统菜单，跟「Mac 原生感」一致。
 * 我们的 Select（components/select.tsx）就是在它上面加了标签和说明。
 */
const meta = { title: "shadcn/Native Select 原生下拉框", component: NativeSelect } satisfies Meta<
  typeof NativeSelect
>;
export default meta;
type Story = StoryObj<typeof meta>;

const models = (
  <>
    <NativeSelectOption value="opus">Claude Opus</NativeSelectOption>
    <NativeSelectOption value="sonnet">Claude Sonnet</NativeSelectOption>
    <NativeSelectOption value="haiku">Claude Haiku</NativeSelectOption>
  </>
);

/** 两种尺寸。 */
export const Sizes: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {(["default", "sm"] as const).map((size) => (
        <NativeSelect key={size} size={size} defaultValue="sonnet" aria-label={size}>
          {models}
        </NativeSelect>
      ))}
    </div>
  ),
};

/** 不可用、出错。 */
export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <NativeSelect disabled aria-label="不可用">
        {models}
      </NativeSelect>
      <NativeSelect aria-invalid aria-label="出错">
        {models}
      </NativeSelect>
    </div>
  ),
};

/** 分组。 */
export const Groups: Story = {
  render: () => (
    <NativeSelect aria-label="分组" className="w-56">
      <NativeSelectOptGroup label="Anthropic">{models}</NativeSelectOptGroup>
      <NativeSelectOptGroup label="DeepSeek">
        <NativeSelectOption value="deepseek-chat">deepseek-chat</NativeSelectOption>
      </NativeSelectOptGroup>
    </NativeSelect>
  ),
};
