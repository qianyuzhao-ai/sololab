import { UnfoldHorizontal } from "lucide-react";
import { type MessageKey, useT } from "../lib/i18n/index.ts";
import { CONTENT_WIDTH_OPTIONS, type ContentWidth } from "../lib/preferences.ts";
import { Button } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

export type ContentWidthButtonProps = {
  value: ContentWidth;
  onChange: (width: ContentWidth) => void;
  menuLabel: string;
  ariaLabel?: string;
  size?: "icon" | "icon-sm";
  className?: string;
  /** 顶栏是系统提示框风格时传 true，否则用按钮原生 title。 */
  tooltip?: boolean;
};

/**
 * 内容宽度快捷切换按钮：在 Coding 顶栏和笔记顶栏复用同一套四档菜单。
 */
export function ContentWidthButton({
  value,
  onChange,
  menuLabel,
  ariaLabel,
  size = "icon-sm",
  className,
  tooltip = false,
}: ContentWidthButtonProps) {
  const { t } = useT();
  const currentLabel = t(`common.contentWidth.${value}.label` as MessageKey);
  const currentSizeLabel = t(`common.contentWidth.${value}.sizeLabel` as MessageKey);
  const hint = t("common.contentWidth.ariaCurrent", {
    menuLabel,
    label: currentLabel,
    sizeLabel: currentSizeLabel,
  });
  const triggerButton = (
    <Button
      type="button"
      variant="ghost"
      size={size}
      className={className}
      aria-label={ariaLabel ?? hint}
      title={tooltip ? undefined : hint}
    >
      <UnfoldHorizontal aria-hidden="true" />
    </Button>
  );

  return (
    <DropdownMenu>
      {tooltip ? (
        <Tooltip>
          <DropdownMenuTrigger asChild>
            <TooltipTrigger asChild>{triggerButton}</TooltipTrigger>
          </DropdownMenuTrigger>
          <TooltipContent>{hint}</TooltipContent>
        </Tooltip>
      ) : (
        <DropdownMenuTrigger asChild>{triggerButton}</DropdownMenuTrigger>
      )}
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>{menuLabel}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (next) onChange(next as ContentWidth);
          }}
        >
          {CONTENT_WIDTH_OPTIONS.map((option) => {
            const label = t(`common.contentWidth.${option.value}.label` as MessageKey);
            const sizeLabel = t(`common.contentWidth.${option.value}.sizeLabel` as MessageKey);
            const description = t(`common.contentWidth.${option.value}.description` as MessageKey);
            return (
              <DropdownMenuRadioItem key={option.value} value={option.value} title={description}>
                <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                  <span>{label}</span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {sizeLabel}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
