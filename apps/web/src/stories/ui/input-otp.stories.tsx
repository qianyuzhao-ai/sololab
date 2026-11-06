import type { Meta, StoryObj } from "@storybook/react-vite";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "../../components/ui/input-otp.tsx";

const meta = {
  title: "shadcn/Input OTP 验证码",
  component: InputOTP,
  args: {
    maxLength: 6,
    children: (
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <InputOTPSlot key={index} index={index} />
        ))}
      </InputOTPGroup>
    ),
  },
} satisfies Meta<typeof InputOTP>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  value = "",
  disabled = false,
  invalid = false,
  focus = false,
}: {
  value?: string;
  disabled?: boolean;
  invalid?: boolean;
  focus?: boolean;
}) {
  return (
    <InputOTP
      maxLength={6}
      defaultValue={value}
      disabled={disabled}
      autoFocus={focus}
      aria-label="验证码"
    >
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <InputOTPSlot key={index} index={index} aria-invalid={invalid} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}
export const Default: Story = { render: () => <Example /> };
export const Focus: Story = { render: () => <Example value="123" focus /> };
export const Filled: Story = { render: () => <Example value="123456" /> };
export const Invalid: Story = { render: () => <Example value="12" invalid /> };
export const Disabled: Story = { render: () => <Example value="123" disabled /> };
