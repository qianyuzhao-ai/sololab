import type { AgentColor } from "@sololab/protocol";

const COLORS: { value: AgentColor; label: string; bg: string }[] = [
  { value: "purple", label: "紫色", bg: "bg-agent-purple" },
  { value: "blue", label: "蓝色", bg: "bg-agent-blue" },
  { value: "red", label: "红色", bg: "bg-agent-red" },
  { value: "orange", label: "橙色", bg: "bg-agent-orange" },
  { value: "green", label: "绿色", bg: "bg-agent-green" },
  { value: "pink", label: "粉色", bg: "bg-agent-pink" },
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
      <div role="radiogroup" aria-label={label} className="flex gap-2.5">
        {COLORS.map((c) => {
          const selected = c.value === value;
          return (
            // 圆点样式没法套在原生 radio 上；button 加 role="radio" 和 aria-checked，键盘和读屏一样能用。
            // biome-ignore lint/a11y/useSemanticElements: 见上
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={c.label}
              onClick={() => onChange(c.value)}
              className={`flex size-8 items-center justify-center rounded-full ${c.bg} ${
                selected ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : ""
              }`}
            >
              {selected && (
                <svg
                  viewBox="0 0 20 20"
                  className="size-4 text-primary-foreground"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4.5 10.5L8.5 14.5L15.5 6" />
                </svg>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
