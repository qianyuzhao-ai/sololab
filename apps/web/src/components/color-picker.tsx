import type { AgentColor } from "@sololab/protocol";
import { Check } from "lucide-react";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group.tsx";

const COLORS: { value: AgentColor; label: string; bg: string }[] = [
  { value: "purple", label: "紫色", bg: "bg-agent-purple!" },
  { value: "blue", label: "蓝色", bg: "bg-agent-blue!" },
  { value: "red", label: "红色", bg: "bg-agent-red!" },
  { value: "orange", label: "橙色", bg: "bg-agent-orange!" },
  { value: "green", label: "绿色", bg: "bg-agent-green!" },
  { value: "pink", label: "粉色", bg: "bg-agent-pink!" },
];

export interface ColorPickerProps {
  value: AgentColor;
  onChange: (color: AgentColor) => void;
  label?: string;
}

/** agent 颜色，六选一。选中项外面一圈 fg 描边，中间打勾。 */
export function ColorPicker({ value, onChange, label = "颜色" }: ColorPickerProps) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-foreground">{label}</span>
      <RadioGroup
        value={value}
        onValueChange={(next) => {
          const color = COLORS.find((c) => c.value === next);
          if (color) onChange(color.value);
        }}
        aria-label={label}
        className="flex gap-2.5"
      >
        {COLORS.map((c) => (
          <RadioGroupItem
            key={c.value}
            value={c.value}
            aria-label={c.label}
            className={`size-8 items-center justify-center border-0 ${c.bg} after:hidden data-checked:ring-2 data-checked:ring-foreground data-checked:ring-offset-2 data-checked:ring-offset-background focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring`}
          >
            <Check
              aria-hidden="true"
              className={`size-4 text-primary-foreground ${c.value === value ? "" : "invisible"}`}
            />
          </RadioGroupItem>
        ))}
      </RadioGroup>
    </div>
  );
}
