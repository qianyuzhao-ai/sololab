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

const TOOL_ITEMS: Array<{ id: AnnotationTool; label: string; icon: ReactNode }> = [
  { id: "rect", label: "矩形", icon: <Square /> },
  { id: "ellipse", label: "圆形", icon: <Circle /> },
  { id: "arrow", label: "箭头", icon: <ArrowUpRight /> },
  { id: "pen", label: "画笔", icon: <Pencil /> },
  { id: "mosaic", label: "马赛克", icon: <Grid2x2 /> },
  { id: "text", label: "文字", icon: <Type /> },
];

const TARGET_LANGUAGE_OPTIONS: Array<{ value: ScreenshotTargetLanguage; label: string }> = [
  { value: "auto", label: "自动" },
  { value: "zh-CN", label: "简体中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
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

  const sizeLabels = activeTool === "text" ? ["小", "中", "大"] : ["细", "中", "粗"];

  const translateActive = translation.status === "ready" && translation.visible;
  const showSetupLink = !hasTranslateAiKey || /API Key|AI 模型|配置/.test(translation.error ?? "");

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className={`flex items-end gap-2 select-none ${placement === "top" ? "flex-col-reverse" : "flex-col"}`}
      >
        <div
          role="toolbar"
          aria-label="截屏工具栏"
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          className="flex items-center gap-0.5 rounded-xl border border-border bg-popover/95 px-1.5 py-1 text-popover-foreground shadow-xl backdrop-blur-md"
        >
          {TOOL_ITEMS.map((item) => (
            <ToolbarButton
              key={item.id}
              label={item.label}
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
                ? "正在翻译图中文字"
                : translateActive
                  ? "切换显示原图"
                  : "翻译图中文字"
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

          <ToolbarButton label="撤销" disabled={busy || !canUndo} onClick={onUndo}>
            <Undo2 />
          </ToolbarButton>

          <ToolbarButton label="下载保存" disabled={busy} onClick={onDownload}>
            <Download />
          </ToolbarButton>

          <ToolbarButton
            label="取消"
            disabled={busy}
            onClick={onCancel}
            className="text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400"
          >
            <X />
          </ToolbarButton>

          <ToolbarButton
            label="完成并复制到剪贴板"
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
                aria-label="画笔参数"
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                className="m-0 flex items-center gap-2 rounded-lg border border-border bg-popover/95 px-2.5 py-1.5 text-popover-foreground shadow-lg backdrop-blur-md"
              >
                <fieldset className="m-0 flex items-center gap-1 border-0 p-0" aria-label="尺寸">
                  {sizePreviewDots.map((val, idx) => {
                    const selected = activeSizeIndex === idx;
                    const dotPx = idx === 0 ? 5 : idx === 1 ? 8 : 11;
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-label={`尺寸 ${sizeLabels[idx]}`}
                        aria-pressed={selected}
                        onClick={() => onChangeSizeIndex(idx)}
                        className={`grid size-6 place-items-center rounded-md transition-colors ${
                          selected
                            ? "bg-accent text-accent-foreground ring-1 ring-border"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        {activeTool === "text" ? (
                          <span className="text-[11px] font-medium">{sizeLabels[idx]}</span>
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
                      aria-label="颜色"
                    >
                      {ANNOTATION_COLORS.map((swatch) => {
                        const selected = color.toLowerCase() === swatch.toLowerCase();
                        return (
                          <button
                            key={swatch}
                            type="button"
                            aria-label={`颜色 ${swatch}`}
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
                aria-label="翻译状态栏"
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                className="m-0 flex items-center gap-2 rounded-lg border border-border bg-popover/95 px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg backdrop-blur-md"
              >
                {translation.status === "loading" && (
                  <>
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                    <span className="text-muted-foreground">正在识别并翻译图中文字…</span>
                    <Button type="button" size="xs" variant="ghost" onClick={onCancelTranslate}>
                      取消
                    </Button>
                  </>
                )}

                {translation.status === "ready" && (
                  <>
                    {translation.blocks.length === 0 ? (
                      <span className="text-muted-foreground">未在选区中识别到文字</span>
                    ) : (
                      <fieldset
                        aria-label="显示切换"
                        className="m-0 inline-flex items-center rounded-md border border-border bg-muted p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={translation.visible}
                          onClick={() => onToggleTranslationVisible(true)}
                          className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                            translation.visible
                              ? "bg-background text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          译文
                        </button>
                        <button
                          type="button"
                          aria-pressed={!translation.visible}
                          onClick={() => onToggleTranslationVisible(false)}
                          className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${
                            !translation.visible
                              ? "bg-background text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          原图
                        </button>
                      </fieldset>
                    )}

                    <NativeSelect
                      size="sm"
                      aria-label="翻译目标语言"
                      value={translation.targetLanguage}
                      onChange={(event) =>
                        onChangeTargetLanguage(event.target.value as ScreenshotTargetLanguage)
                      }
                      className="w-26 text-xs"
                    >
                      {TARGET_LANGUAGE_OPTIONS.map((opt) => (
                        <NativeSelectOption key={opt.value} value={opt.value}>
                          {opt.label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>

                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="重新翻译"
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
                      {translation.error || "翻译失败，请重试"}
                    </span>
                    {showSetupLink && (
                      <Button type="button" size="xs" variant="outline" onClick={onOpenAiSettings}>
                        去配置
                      </Button>
                    )}
                    <Button type="button" size="xs" variant="ghost" onClick={onRetranslate}>
                      重试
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
