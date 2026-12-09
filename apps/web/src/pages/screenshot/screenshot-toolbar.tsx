import type { ScreenshotTargetLanguage } from "@sololab/desktop/api";
import {
  ArrowUpRight,
  Check,
  Circle,
  Download,
  Grid2x2,
  Languages,
  Loader2,
  Pencil,
  RefreshCw,
  Square,
  Type,
  Undo2,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import {
  ANNOTATION_COLORS,
  type AnnotationTool,
  MOSAIC_BRUSH_SIZES,
  STROKE_WIDTHS,
  TEXT_FONT_SIZES,
  type TranslationOverlayState,
} from "./types.ts";

export type ScreenshotToolbarProps = {
  activeTool: AnnotationTool | null;
  color: string;
  strokeWidthIndex: number;
  mosaicSizeIndex: number;
  fontSizeIndex: number;
  canUndo: boolean;
  busy?: boolean;
  placement?: "bottom" | "top" | "inside";
  translation: TranslationOverlayState;
  hasTranslateAiKey: boolean;
  onSelectTool: (tool: AnnotationTool) => void;
  onChangeColor: (color: string) => void;
  onChangeSizeIndex: (index: number) => void;
  onTranslate: () => void;
  onCancelTranslate: () => void;
  onToggleTranslationVisible: (visible: boolean) => void;
  onChangeTargetLanguage: (language: ScreenshotTargetLanguage) => void;
  onRetranslate: () => void;
  onOpenAiSettings: () => void;
  onUndo: () => void;
  onDownload: () => void;
  onCancel: () => void;
  onConfirm: () => void;
};

const TOOL_ITEMS: Array<{ id: AnnotationTool; labelKey: MessageKey; icon: ReactNode }> = [
  { id: "rect", labelKey: "screenshot.toolbar.tool.rect", icon: <Square /> },
  { id: "ellipse", labelKey: "screenshot.toolbar.tool.ellipse", icon: <Circle /> },
  { id: "arrow", labelKey: "screenshot.toolbar.tool.arrow", icon: <ArrowUpRight /> },
  { id: "pen", labelKey: "screenshot.toolbar.tool.pen", icon: <Pencil /> },
  { id: "mosaic", labelKey: "screenshot.toolbar.tool.mosaic", icon: <Grid2x2 /> },
  { id: "text", labelKey: "screenshot.toolbar.tool.text", icon: <Type /> },
];

function ToolbarButton({
  label,
  active = false,
  disabled = false,
  className,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant={active ? "secondary" : "ghost"}
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onClick={onClick}
          className={className}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/** 截屏悬浮工具栏：包含 6 种标注工具、原位翻译控制和下载/取消/确认进剪贴板操作。 */
export function ScreenshotToolbar({
  activeTool,
  color,
  strokeWidthIndex,
  mosaicSizeIndex,
  fontSizeIndex,
  canUndo,
  busy = false,
  placement = "bottom",
  translation,
  hasTranslateAiKey,
  onSelectTool,
  onChangeColor,
  onChangeSizeIndex,
  onTranslate,
  onCancelTranslate,
  onToggleTranslationVisible,
  onChangeTargetLanguage,
  onRetranslate,
  onOpenAiSettings,
  onUndo,
  onDownload,
  onCancel,
  onConfirm,
}: ScreenshotToolbarProps) {
  const { t } = useT();
  const showStyleBar = activeTool !== null;
  const showTranslateBar = translation.status !== "idle";

  const activeSizeIndex =
    activeTool === "mosaic"
      ? mosaicSizeIndex
      : activeTool === "text"
        ? fontSizeIndex
        : strokeWidthIndex;

  const sizePreviewDots =
    activeTool === "mosaic"
      ? MOSAIC_BRUSH_SIZES
      : activeTool === "text"
        ? TEXT_FONT_SIZES
        : STROKE_WIDTHS;

  const sizeLabels =
    activeTool === "text"
      ? [
          t("screenshot.toolbar.textSize.0"),
          t("screenshot.toolbar.textSize.1"),
          t("screenshot.toolbar.textSize.2"),
        ]
      : [
          t("screenshot.toolbar.strokeSize.0"),
          t("screenshot.toolbar.strokeSize.1"),
          t("screenshot.toolbar.strokeSize.2"),
        ];

  const targetLanguageOptions: Array<{ value: ScreenshotTargetLanguage; label: string }> = [
    { value: "auto", label: t("screenshot.toolbar.langAuto") },
    { value: "zh-CN", label: "简体中文" },
    { value: "en", label: "English" },
    { value: "ja", label: "日本語" },
    { value: "ko", label: "한국어" },
  ];

  const translateActive = translation.status === "ready" && translation.visible;
  const showSetupLink =
    !hasTranslateAiKey ||
    /API Key|AI 模型|配置|AI Model|configur|not set/i.test(translation.error ?? "");

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className={`flex items-end gap-2 select-none ${placement === "top" ? "flex-col-reverse" : "flex-col"}`}
      >
        <div
          role="toolbar"
          aria-label={t("screenshot.toolbar.aria")}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          className="flex items-center gap-0.5 rounded-xl border border-border bg-popover/95 px-1.5 py-1 text-popover-foreground shadow-elevation-floating backdrop-blur-md"
        >
          {TOOL_ITEMS.map((item) => (
            <ToolbarButton
              key={item.id}
              label={t(item.labelKey)}
              active={activeTool === item.id}
              disabled={busy}
              onClick={() => onSelectTool(item.id)}
            >
              {item.icon}
            </ToolbarButton>
          ))}

          <div aria-hidden="true" className="mx-1 h-4 w-px bg-border" />

          <ToolbarButton
            label={
              translation.status === "loading"
                ? t("screenshot.toolbar.translate.loading")
                : translateActive
                  ? t("screenshot.toolbar.translate.showOriginal")
                  : t("screenshot.toolbar.translate.start")
            }
            active={translateActive || translation.status === "loading"}
            disabled={busy}
            onClick={onTranslate}
          >
            {translation.status === "loading" ? (
              <Loader2 className="animate-spin text-primary" />
            ) : (
              <Languages />
            )}
          </ToolbarButton>

          <div aria-hidden="true" className="mx-1 h-4 w-px bg-border" />

          <ToolbarButton
            label={t("screenshot.toolbar.undo")}
            disabled={busy || !canUndo}
            onClick={onUndo}
          >
            <Undo2 />
          </ToolbarButton>

          <ToolbarButton
            label={t("screenshot.toolbar.download")}
            disabled={busy}
            onClick={onDownload}
          >
            <Download />
          </ToolbarButton>

          <ToolbarButton
            label={t("screenshot.toolbar.cancel")}
            disabled={busy}
            onClick={onCancel}
            className="text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
          >
            <X />
          </ToolbarButton>

          <ToolbarButton
            label={t("screenshot.toolbar.confirm")}
            disabled={busy}
            onClick={onConfirm}
            className="text-green-600 hover:bg-green-500/10 hover:text-green-600 dark:text-green-400 dark:hover:text-green-400"
          >
            <Check />
          </ToolbarButton>
        </div>

        {(showStyleBar || showTranslateBar) && (
          <div className="flex flex-col items-end gap-1.5">
            {showStyleBar && (
              <fieldset
                aria-label={t("screenshot.toolbar.styleAria")}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                className="m-0 flex items-center gap-2 rounded-xl border border-border bg-popover/95 px-2.5 py-1.5 text-popover-foreground shadow-elevation-floating backdrop-blur-md"
              >
                <fieldset
                  className="m-0 flex items-center gap-1 border-0 p-0"
                  aria-label={t("screenshot.toolbar.sizeAria")}
                >
                  {sizePreviewDots.map((val, idx) => {
                    const selected = activeSizeIndex === idx;
                    const dotPx = idx === 0 ? 5 : idx === 1 ? 8 : 11;
                    const sizeLabel = sizeLabels[idx] ?? "";
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-label={t("screenshot.toolbar.sizeItemAria", { label: sizeLabel })}
                        aria-pressed={selected}
                        onClick={() => onChangeSizeIndex(idx)}
                        className={`grid size-6 place-items-center rounded-md transition-colors ${
                          selected
                            ? "bg-accent text-accent-foreground ring-1 ring-border"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        {activeTool === "text" ? (
                          <span className="text-[11px] font-medium">{sizeLabel}</span>
                        ) : (
                          <span
                            className="rounded-full bg-current"
                            style={{ width: dotPx, height: dotPx }}
                          />
                        )}
                      </button>
                    );
                  })}
                </fieldset>

                {activeTool !== "mosaic" && (
                  <>
                    <div aria-hidden="true" className="h-4 w-px bg-border" />
                    <fieldset
                      className="m-0 flex items-center gap-1.5 border-0 p-0"
                      aria-label={t("screenshot.toolbar.colorAria")}
                    >
                      {ANNOTATION_COLORS.map((swatch) => {
                        const selected = color.toLowerCase() === swatch.toLowerCase();
                        return (
                          <button
                            key={swatch}
                            type="button"
                            aria-label={t("screenshot.toolbar.colorItemAria", { swatch })}
                            aria-pressed={selected}
                            onClick={() => onChangeColor(swatch)}
                            className={`size-4 rounded-full border transition-transform ${
                              selected
                                ? "scale-110 ring-2 ring-ring ring-offset-1 ring-offset-popover"
                                : "border-border hover:scale-105"
                            }`}
                            style={{ backgroundColor: swatch }}
                          />
                        );
                      })}
                    </fieldset>
                  </>
                )}
              </fieldset>
            )}

            {showTranslateBar && (
              <fieldset
                aria-label={t("screenshot.toolbar.translateBarAria")}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                className="m-0 flex items-center gap-2 rounded-xl border border-border bg-popover/95 px-2.5 py-1.5 text-xs text-popover-foreground shadow-elevation-floating backdrop-blur-md"
              >
                {translation.status === "loading" && (
                  <>
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                    <span className="text-muted-foreground">
                      {t("screenshot.toolbar.translating")}
                    </span>
                    <Button type="button" size="xs" variant="ghost" onClick={onCancelTranslate}>
                      {t("common.cancel")}
                    </Button>
                  </>
                )}

                {translation.status === "ready" && (
                  <>
                    {translation.blocks.length === 0 ? (
                      <span className="text-muted-foreground">
                        {t("screenshot.toolbar.noTextFound")}
                      </span>
                    ) : (
                      <fieldset
                        aria-label={t("screenshot.toolbar.toggleViewAria")}
                        className="m-0 inline-flex items-center rounded-lg border border-border/65 bg-surface-elevated p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={translation.visible}
                          onClick={() => onToggleTranslationVisible(true)}
                          className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                            translation.visible
                              ? "bg-background text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {t("screenshot.toolbar.viewTranslated")}
                        </button>
                        <button
                          type="button"
                          aria-pressed={!translation.visible}
                          onClick={() => onToggleTranslationVisible(false)}
                          className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                            !translation.visible
                              ? "bg-background text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {t("screenshot.toolbar.viewOriginal")}
                        </button>
                      </fieldset>
                    )}

                    <NativeSelect
                      size="sm"
                      aria-label={t("screenshot.toolbar.targetLanguageAria")}
                      value={translation.targetLanguage}
                      onChange={(event) =>
                        onChangeTargetLanguage(event.target.value as ScreenshotTargetLanguage)
                      }
                      className="w-26 text-xs"
                    >
                      {targetLanguageOptions.map((opt) => (
                        <NativeSelectOption key={opt.value} value={opt.value}>
                          {opt.label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>

                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("screenshot.toolbar.retranslate")}
                      onClick={onRetranslate}
                    >
                      <RefreshCw />
                    </Button>
                  </>
                )}

                {translation.status === "error" && (
                  <>
                    <span
                      className="max-w-64 truncate text-red-600 dark:text-red-400"
                      title={translation.error}
                    >
                      {translation.error || t("screenshot.error.translateFailed")}
                    </span>
                    {showSetupLink && (
                      <Button type="button" size="xs" variant="outline" onClick={onOpenAiSettings}>
                        {t("screenshot.toolbar.openSetup")}
                      </Button>
                    )}
                    <Button type="button" size="xs" variant="ghost" onClick={onRetranslate}>
                      {t("common.retry")}
                    </Button>
                  </>
                )}
              </fieldset>
            )}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
