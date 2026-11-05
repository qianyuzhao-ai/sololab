import type { ProviderKind } from "@sololab/protocol";
import { ProviderLogo } from "./provider-logo.tsx";

export interface ProviderOptionProps {
  name: string;
  /** 决定卡片上画哪个标志。 */
  kind: ProviderKind;
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
}

/** 选厂商的卡片，四个一排。选中用 primary 描边加 primary-soft 底。 */
export function ProviderOption({ name, kind, selected, onSelect, disabled }: ProviderOptionProps) {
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
          ? "border-primary bg-primary-soft ring-1 ring-primary"
          : "border-border bg-muted hover:bg-accent"
      }`}
    >
      <ProviderLogo kind={kind} />
      <span className="text-sm text-foreground">{name}</span>
    </button>
  );
}
