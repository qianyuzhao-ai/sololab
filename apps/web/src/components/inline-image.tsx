import { ImageOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useT } from "../lib/i18n/index.ts";
import { useLocalImage } from "../lib/local-image.ts";
import { cn } from "../lib/utils.ts";
import { ImagePreviewDialog } from "./image-preview-dialog.tsx";

export interface InlineImageProps {
  /** 可直接传给 <img> 的安全地址（data: / blob: / http(s): / 相对静态路径）。 */
  src?: string;
  /** 桌面端通过 IPC 读取的本地图片绝对路径（优先级低于 src）。 */
  localPath?: string;
  /** 本地图片 MIME 类型，缺省按路径后缀自动推导。 */
  mimeType?: string;
  /** 图片替代文字与弹窗标题。 */
  alt?: string;
  /** 展示在图片下方的轻量说明（例如文件名）。 */
  caption?: string;
  /** 悬浮提示（例如完整路径或 URL）。 */
  description?: string;
  /** 加载失败时是否静默隐藏（适合从工具参数自动推测出的路径，避免文件不存在时破坏版面）。 */
  silentOnError?: boolean;
  /** 限制预览图最大尺寸的样式类名，默认适合工具调用与对话内联查看。 */
  imageClassName?: string;
  className?: string;
}

/**
 * 通用内联图片预览组件（给 Coding 时间线工具调用、Agent 回复块与 Markdown 共用）：
 * - 保持原始宽高比，不裁切画面；
 * - 支持内联 data:/http(s):/blob: 地址，也支持在桌面端自动读取本地绝对路径图片；
 * - 点击图片即可打开 ImagePreviewDialog 大图缩放预览；
 * - 根节点使用 phrasing 元素（span/button），可安全嵌套在 Markdown 段落 <p> 内。
 */
export function InlineImage({
  src,
  localPath,
  mimeType,
  alt,
  caption,
  description,
  silentOnError = false,
  imageClassName,
  className,
}: InlineImageProps) {
  const { t } = useT();
  const effectiveAlt = alt?.trim() || caption?.trim() || t("imagePreview.defaultAlt");
  const local = useLocalImage(src ? undefined : localPath, mimeType);
  const resolvedSrc = src ?? local.src;
  const [failedSrc, setFailedSrc] = useState<string>();
  const [previewOpen, setPreviewOpen] = useState(false);

  const hasRenderError = Boolean(resolvedSrc && failedSrc === resolvedSrc);
  const effectiveSrc = hasRenderError ? undefined : resolvedSrc;
  const isError = hasRenderError || (!src && local.error);
  const isLoading = !src && local.loading;

  useEffect(() => {
    if (!effectiveSrc) setPreviewOpen(false);
  }, [effectiveSrc]);

  if (isLoading) {
    if (silentOnError) return null;
    return (
      <span
        role="status"
        aria-label={effectiveAlt}
        className={cn(
          "inline-block h-28 w-44 max-w-full animate-pulse rounded-lg border border-border/60 bg-muted/50 align-middle",
          className,
        )}
      />
    );
  }

  if (!effectiveSrc || isError) {
    if (silentOnError) return null;
    return (
      <span
        title={description ?? localPath ?? effectiveAlt}
        className={cn(
          "inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground align-middle",
          className,
        )}
      >
        <ImageOff aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">
          {caption || effectiveAlt || t("imagePreview.loadError")}
        </span>
      </span>
    );
  }

  return (
    <>
      <span
        data-slot="inline-image"
        className={cn(
          "inline-flex max-w-full flex-col overflow-hidden rounded-lg border border-border/70 bg-muted/20 align-top transition-colors hover:border-border",
          className,
        )}
      >
        <button
          type="button"
          aria-label={t("imagePreview.previewAria", { title: effectiveAlt })}
          title={
            description
              ? `${description} · ${t("imagePreview.clickToZoom")}`
              : t("imagePreview.clickToZoom")
          }
          onClick={() => setPreviewOpen(true)}
          className="group/inline-image block max-w-full cursor-zoom-in text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <img
            src={effectiveSrc}
            alt={effectiveAlt}
            loading="lazy"
            onError={() => setFailedSrc(effectiveSrc)}
            className={cn(
              "block max-h-64 max-w-full object-contain transition-opacity duration-150 group-hover/inline-image:opacity-95",
              imageClassName,
            )}
          />
          {caption && (
            <span
              title={description ?? caption}
              className="block max-w-full truncate border-t border-border/50 bg-card/85 px-2.5 py-1 font-mono text-[11px] leading-snug text-muted-foreground"
            >
              {caption}
            </span>
          )}
        </button>
      </span>
      <ImagePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        src={effectiveSrc}
        alt={effectiveAlt}
      />
    </>
  );
}
