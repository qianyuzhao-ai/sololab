import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../lib/i18n/index.ts";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
const DEFAULT_SCALE = 1;
const DOUBLE_CLICK_SCALE = 2;

export interface ImagePreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string;
  alt?: string;
}

/**
 * 通用图片大图预览弹窗：
 * - 基于 shadcn Dialog，支持 Esc 或点击遮罩关闭；
 * - 支持工具栏缩放、快捷键（+/- 缩放、0 还原）以及双击图片在适配窗口与 200% 之间切换。
 */
export function ImagePreviewDialog({ open, onOpenChange, src, alt }: ImagePreviewDialogProps) {
  const { t } = useT();
  const effectiveAlt = alt ?? t("imagePreview.defaultAlt");
  const [scale, setScale] = useState<number>(DEFAULT_SCALE);
  const [fitWidth, setFitWidth] = useState<number>();
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!open) {
      setScale(DEFAULT_SCALE);
      setFitWidth(undefined);
    }
  }, [open]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换预览图片时重置缩放比例和基准宽度
  useEffect(() => {
    setScale(DEFAULT_SCALE);
    setFitWidth(undefined);
  }, [src]);

  const captureFitWidth = useCallback(() => {
    const width = imgRef.current?.getBoundingClientRect().width ?? 0;
    if (width > 0) setFitWidth(width);
  }, []);

  const zoomIn = useCallback(() => {
    setScale((current) => {
      if (current === DEFAULT_SCALE) captureFitWidth();
      const next = ZOOM_STEPS.find((step) => step > current);
      return next ?? MAX_SCALE;
    });
  }, [captureFitWidth]);

  const zoomOut = useCallback(() => {
    setScale((current) => {
      if (current === DEFAULT_SCALE) captureFitWidth();
      for (let i = ZOOM_STEPS.length - 1; i >= 0; i -= 1) {
        const step = ZOOM_STEPS[i];
        if (step !== undefined && step < current) return step;
      }
      return MIN_SCALE;
    });
  }, [captureFitWidth]);

  const resetZoom = useCallback(() => {
    setScale(DEFAULT_SCALE);
  }, []);

  const toggleDoubleClickZoom = useCallback(() => {
    setScale((current) => {
      if (current === DEFAULT_SCALE) {
        captureFitWidth();
        return DOUBLE_CLICK_SCALE;
      }
      return DEFAULT_SCALE;
    });
  }, [captureFitWidth]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomIn();
      } else if (event.key === "-") {
        event.preventDefault();
        zoomOut();
      } else if (event.key === "0") {
        event.preventDefault();
        resetZoom();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, resetZoom, zoomIn, zoomOut]);

  const zoomed = scale !== DEFAULT_SCALE;
  const percent = Math.round(scale * 100);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[92vh] w-fit max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[92vw]"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{effectiveAlt}</DialogTitle>
          <DialogDescription>{t("imagePreview.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-4 border-b border-border/60 bg-surface-elevated/80 px-3 py-2">
          <span className="truncate text-xs font-medium text-muted-foreground">{effectiveAlt}</span>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("imagePreview.zoomOutAria")}
              title={t("imagePreview.zoomOutTitle")}
              disabled={scale <= MIN_SCALE}
              onClick={zoomOut}
            >
              <ZoomOut />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t("imagePreview.resetZoomAria")}
              title={t("imagePreview.resetZoomTitle")}
              className="min-w-12 px-1.5 font-mono text-xs tabular-nums"
              onClick={resetZoom}
            >
              {percent}%
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("imagePreview.zoomInAria")}
              title={t("imagePreview.zoomInTitle")}
              disabled={scale >= MAX_SCALE}
              onClick={zoomIn}
            >
              <ZoomIn />
            </Button>
            {zoomed && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("imagePreview.restoreDefaultAria")}
                title={t("imagePreview.resetZoomTitle")}
                onClick={resetZoom}
              >
                <RotateCcw />
              </Button>
            )}
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("imagePreview.closeAria")}
                title={t("imagePreview.closeTitle")}
              >
                <X />
              </Button>
            </DialogClose>
          </div>
        </div>

        <div className="flex max-h-[calc(92vh-3rem)] max-w-[92vw] items-center justify-center overflow-auto bg-background p-3">
          <img
            ref={imgRef}
            src={src}
            alt={effectiveAlt}
            onLoad={() => {
              if (scale === DEFAULT_SCALE) captureFitWidth();
            }}
            onDoubleClick={toggleDoubleClickZoom}
            title={zoomed ? t("imagePreview.doubleClickFit") : t("imagePreview.doubleClickZoom")}
            style={
              zoomed
                ? {
                    width: fitWidth ? `${Math.round(fitWidth * scale)}px` : `${percent}%`,
                    maxWidth: "none",
                    maxHeight: "none",
                  }
                : undefined
            }
            className={
              zoomed
                ? "block shrink-0 select-none rounded-lg cursor-zoom-out"
                : "block max-h-[80vh] max-w-[86vw] select-none rounded-lg object-contain cursor-zoom-in"
            }
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
