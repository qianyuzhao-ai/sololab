import type { ProviderKind } from "@sololab/protocol";
import { ProviderLogo } from "./provider-logo.tsx";
import { RadioGroupItem } from "./ui/radio-group.tsx";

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
    <RadioGroupItem
      value={kind}
      aria-label={name}
      disabled={disabled}
      onClick={onSelect}
      className={`flex h-auto w-auto aspect-auto flex-1 flex-col items-center gap-2.5 rounded-lg border px-2 pt-4 pb-3.5 transition-colors duration-150 after:hidden disabled:opacity-40 ${
        selected
          ? "border-primary! bg-primary-soft! text-foreground ring-1 ring-primary"
          : "border-border! bg-muted! text-foreground hover:bg-accent!"
      }`}
    >
      <ProviderLogo kind={kind} />
      <span className="text-sm text-foreground">{name}</span>
    </RadioGroupItem>
  );
}
