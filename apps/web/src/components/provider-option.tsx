export interface ProviderOptionProps {
  name: string;
  /** 卡片上的大字。正式上线前换成厂商官方的标志。 */
  initial: string;
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
}

/** 选厂商的卡片，四个一排。选中用 accent 描边加 accent-soft 底。 */
export function ProviderOption({
  name,
  initial,
  selected,
  onSelect,
  disabled,
}: ProviderOptionProps) {
  return (
    // 卡片样式没法套在原生 radio 上；button 加 role="radio" 和 aria-checked，键盘和读屏一样能用。
    // biome-ignore lint/a11y/useSemanticElements: 见上
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={name}
      disabled={disabled}
      onClick={onSelect}
      className={`flex flex-1 flex-col items-center gap-2.5 rounded-lg border px-2 pt-4 pb-3.5 transition-colors duration-150 disabled:opacity-40 ${
        selected
          ? "border-accent bg-accent-soft ring-1 ring-accent"
          : "border-border bg-surface hover:bg-surface-2"
      }`}
    >
      <span
        aria-hidden="true"
        className="flex size-9 items-center justify-center rounded-md bg-surface-2 text-title text-fg"
      >
        {initial}
      </span>
      <span className="text-footnote text-fg">{name}</span>
    </button>
  );
}
