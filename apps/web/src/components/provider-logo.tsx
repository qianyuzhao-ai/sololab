import type { ProviderKind } from "@sololab/protocol";
import { SettingsIcon } from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { ClaudeLogo, DeepSeekLogo, OpenAILogo } from "./brand-logos.tsx";

const LOGOS: Partial<Record<ProviderKind, ComponentType<SVGProps<SVGSVGElement>>>> = {
  openai: OpenAILogo,
  anthropic: ClaudeLogo,
  deepseek: DeepSeekLogo,
};

export interface ProviderLogoProps {
  kind: ProviderKind;
  /** md 是 36×36（厂商卡片、引导页列表），lg 是 40×40（设置页列表）。 */
  size?: "md" | "lg";
}

/**
 * 厂商标志的小方块。官方厂商画品牌标志；自定义配置使用设置图标。
 */
export function ProviderLogo({ kind, size = "md" }: ProviderLogoProps) {
  const Logo = LOGOS[kind];
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-md bg-accent text-foreground ${
        size === "lg" ? "size-10" : "size-9"
      }`}
    >
      {Logo ? <Logo className="size-6" /> : <SettingsIcon size={20} aria-hidden="true" />}
    </span>
  );
}
