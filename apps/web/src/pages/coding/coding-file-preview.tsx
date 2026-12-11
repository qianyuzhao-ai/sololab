import { ExternalLink, Music2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  baseName,
  decodeBase64Bytes,
  encodeText,
  type FilePreviewInfo,
  formatFileSize,
} from "../../lib/coding/project-files.ts";
import { fileOpenWith } from "../../lib/desktop.ts";
import { useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;
const MIN_SCALE = 0.25;
const MAX_SCALE = 4;
const DEFAULT_SCALE = 1;
const DOUBLE_CLICK_SCALE = 2;

export interface CodingFilePreviewProps {
  path: string;
  absolutePath: string;
  preview: FilePreviewInfo;
  /** base64 编码的二进制文件内容（位图、PDF、音视频）。 */
  dataBase64?: string;
  /** SVG 源码文本，用于实时预览尚未保存的 SVG 改动。 */
  svgText?: string;
  bytes: number;
  /** 右上角如果有源码/预览浮动切换按钮（如 SVG），给工具栏留出避让间距。 */
  reserveTopRightSpace?: boolean;
}

/** 根据文件字节或 SVG 文本构造预览地址；优先用 Blob URL 并在卸载或变更时及时回收。 */
function usePreviewObjectUrl(
  preview: FilePreviewInfo,
  dataBase64: string | undefined,
  svgText: string | undefined,
): string | undefined {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let createdBlobUrl: string | undefined;
    try {
      if (svgText !== undefined) {
        if (typeof URL.createObjectURL === "function") {
          createdBlobUrl = URL.createObjectURL(new Blob([svgText], { type: preview.mimeType }));
          setUrl(createdBlobUrl);
        } else {
          setUrl(`data:${preview.mimeType};base64,${encodeText(svgText)}`);
        }
      } else if (dataBase64 !== undefined) {
        if (typeof URL.createObjectURL === "function") {
          const bytes = decodeBase64Bytes(dataBase64);
          createdBlobUrl = URL.createObjectURL(new Blob([bytes], { type: preview.mimeType }));
          setUrl(createdBlobUrl);
        } else {
          setUrl(`data:${preview.mimeType};base64,${dataBase64}`);
        }
      } else {
        setUrl(undefined);
      }
    } catch {
      setUrl(undefined);
    }

    return () => {
      if (createdBlobUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [preview.mimeType, dataBase64, svgText]);

  return url;
}

/**
 * 文件面板里的只读媒体/文档预览器：支持常见图像（含 SVG）、PDF、视频与音频。
 */
export function CodingFilePreview({
  path,
  absolutePath,
  preview,
  dataBase64,
  svgText,
  bytes,
  reserveTopRightSpace = false,
}: CodingFilePreviewProps) {
  const { t } = useT();
  const fileName = baseName(path);
  const objectUrl = usePreviewObjectUrl(preview, dataBase64, svgText);
  const [scale, setScale] = useState<number>(DEFAULT_SCALE);
  const [fitWidth, setFitWidth] = useState<number>();
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>();
  const [imageError, setImageError] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换文件或内容刷新时重置缩放和加载错误状态。
  useEffect(() => {
    setScale(DEFAULT_SCALE);
    setFitWidth(undefined);
    setDimensions(undefined);
    setImageError(false);
  }, [path, objectUrl]);

  const captureFitWidth = useCallback(() => {
    const width = imgRef.current?.getBoundingClientRect().width ?? 0;
    if (width > 0) setFitWidth(width);
  }, []);

  const zoomIn = useCallback(() => {
    setScale((current) => {
      if (current === DEFAULT_SCALE) captureFitWidth();
      return ZOOM_STEPS.find((step) => step > current) ?? MAX_SCALE;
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

  const openExternal = () => void fileOpenWith(absolutePath, null).catch(() => {});
  const zoomed = scale !== DEFAULT_SCALE;
  const percent = Math.round(scale * 100);

  return (
    <div
      data-slot="coding-file-preview"
      data-preview-kind={preview.kind}
      className="flex min-h-0 flex-1 flex-col bg-background"
    >
      <div
        className={`flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-surface-elevated/40 px-3 text-xs text-muted-foreground ${
          reserveTopRightSpace ? "pr-36" : ""
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium uppercase text-foreground">
            {preview.extension}
          </span>
          {dimensions && (
            <span className="shrink-0 tabular-nums">
              {dimensions.width} × {dimensions.height}
            </span>
          )}
          <span className="truncate tabular-nums">{formatFileSize(bytes)}</span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {preview.kind === "image" && !imageError && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("imagePreview.zoomOutAria")}
                title={t("imagePreview.zoomOutTitle")}
                disabled={scale <= MIN_SCALE}
                onClick={zoomOut}
              >
                <ZoomOut aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={t("imagePreview.resetZoomAria")}
                title={t("imagePreview.resetZoomTitle")}
                className="min-w-11 px-1.5 font-mono text-xs tabular-nums"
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
                <ZoomIn aria-hidden="true" />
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
                  <RotateCcw aria-hidden="true" />
                </Button>
              )}
            </>
          )}
          {isDesktop && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t("coding.files.preview.openExternal")}
              title={t("coding.files.preview.openExternal")}
              onClick={openExternal}
            >
              <ExternalLink aria-hidden="true" />
              <span className="hidden @md:inline">{t("coding.files.preview.openExternal")}</span>
            </Button>
          )}
        </div>
      </div>

      {!objectUrl ? (
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          {t("coding.files.preview.loading")}
        </div>
      ) : preview.kind === "image" ? (
        imageError ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-muted-foreground">{t("coding.files.preview.imageError")}</p>
            {isDesktop && (
              <Button type="button" size="sm" variant="outline" onClick={openExternal}>
                <ExternalLink aria-hidden="true" />
                {t("coding.files.preview.openExternal")}
              </Button>
            )}
          </div>
        ) : (
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto overscroll-contain p-4"
            style={{
              backgroundImage:
                "linear-gradient(45deg, color-mix(in oklch, var(--muted) 55%, transparent) 25%, transparent 25%), linear-gradient(-45deg, color-mix(in oklch, var(--muted) 55%, transparent) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, color-mix(in oklch, var(--muted) 55%, transparent) 75%), linear-gradient(-45deg, transparent 75%, color-mix(in oklch, var(--muted) 55%, transparent) 75%)",
              backgroundSize: "16px 16px",
              backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
            }}
          >
            <img
              ref={imgRef}
              src={objectUrl}
              alt={fileName}
              onLoad={(event) => {
                const img = event.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setDimensions({ width: img.naturalWidth, height: img.naturalHeight });
                }
                if (scale === DEFAULT_SCALE) captureFitWidth();
              }}
              onError={() => setImageError(true)}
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
                  ? "block shrink-0 select-none rounded-md shadow-xs cursor-zoom-out"
                  : "block max-h-full max-w-full select-none rounded-md object-contain shadow-xs cursor-zoom-in"
              }
            />
          </div>
        )
      ) : preview.kind === "pdf" ? (
        <iframe
          src={objectUrl}
          title={fileName}
          className="min-h-0 w-full flex-1 border-0 bg-muted/20"
        />
      ) : preview.kind === "video" ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/15 p-4">
          {/* biome-ignore lint/a11y/useMediaCaption: 本地项目视频文件不包含字幕轨 */}
          <video
            src={objectUrl}
            controls
            playsInline
            className="max-h-full max-w-full rounded-lg bg-black/90 shadow-sm outline-none"
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-border/75 bg-surface-elevated/60 p-6 text-center">
            <div className="flex size-12 items-center justify-center rounded-full border border-border/70 bg-background text-muted-foreground">
              <Music2 aria-hidden="true" className="size-5" />
            </div>
            <div className="flex min-w-0 max-w-full flex-col gap-0.5">
              <p className="truncate text-sm font-medium text-foreground" title={fileName}>
                {fileName}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">{formatFileSize(bytes)}</p>
            </div>
            {/* biome-ignore lint/a11y/useMediaCaption: 本地项目音频文件不包含字幕轨 */}
            <audio src={objectUrl} controls className="w-full" />
          </div>
        </div>
      )}
    </div>
  );
}
