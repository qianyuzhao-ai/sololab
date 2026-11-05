export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 读屏软件念的名字。旁边有可见文字时，用 aria-labelledby 指过去也行。 */
  label: string;
  disabled?: boolean;
}

/** 开关。用 button + role="switch"，键盘空格、读屏都能用。 */
export function Toggle({ checked, onChange, label, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-150 disabled:opacity-40 ${
        checked ? "bg-primary" : "bg-border"
      }`}
    >
      <span
        aria-hidden="true"
        className={`size-5 rounded-full shadow transition-transform duration-150 ${
          checked ? "translate-x-[18px] bg-primary-foreground" : "translate-x-0.5 bg-muted"
        }`}
      />
    </button>
  );
}
