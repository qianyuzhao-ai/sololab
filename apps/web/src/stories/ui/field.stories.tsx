import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";

const meta = { title: "shadcn/Field 表单字段", component: Field } satisfies Meta<typeof Field>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Orientations: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-6">
      {(["vertical", "horizontal", "responsive"] as const).map((orientation) => (
        <Field key={orientation} orientation={orientation}>
          <FieldLabel htmlFor={`name-${orientation}`}>项目名称</FieldLabel>
          <FieldContent>
            <Input id={`name-${orientation}`} placeholder="请输入名称" />
            <FieldDescription>用于识别你的项目。</FieldDescription>
          </FieldContent>
        </Field>
      ))}
    </div>
  ),
};

export const States: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-6">
      {(["default", "invalid", "disabled"] as const).map((state) => (
        <Field key={state} data-invalid={state === "invalid"} data-disabled={state === "disabled"}>
          <FieldLabel htmlFor={`field-${state}`}>项目名称</FieldLabel>
          <FieldContent>
            <Input
              id={`field-${state}`}
              placeholder="请输入名称"
              aria-invalid={state === "invalid"}
              disabled={state === "disabled"}
            />
            <FieldDescription>用于识别你的项目。</FieldDescription>
            {state === "invalid" && <FieldError>名称已存在，请换一个。</FieldError>}
          </FieldContent>
        </Field>
      ))}
    </div>
  ),
};
