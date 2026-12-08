import type { ScreenshotCapturePayload, ScreenshotTargetLanguage } from "@sololab/desktop/api";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { t as translate, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { isImeKey } from "../../lib/preferences.ts";
import {
  clamp,
  computeLoupeDrawSpec,
  computeLoupePosition,
  computeToolbarPosition,
  constrainShapePoint,
  formatRgbHex,
  hitTestHandle,
  moveRect,
  normalizeRect,
  resizeRect,
} from "./geometry.ts";
import {
  type ColorSampleCache,
  createPixelatedCanvas,
  exportCroppedPng,
  exportRawCropPng,
  renderAnnotations,
  renderTranslationOverlay,
} from "./render-canvas.ts";
import { ScreenshotToolbar } from "./screenshot-toolbar.tsx";
import {
  ANNOTATION_COLORS,
  type AnnotationItem,
  type AnnotationTool,
  MOSAIC_BRUSH_SIZES,
  type Point,
  type Rect,
  type ResizeHandle,
  STROKE_WIDTHS,
  TEXT_FONT_SIZES,
  type TranslationOverlayState,
} from "./types.ts";

type Phase = "loading" | "selecting" | "editing";

type DragState =
  | { kind: "new-selection"; start: Point }
  | { kind: "move-selection"; start: Point; initial: Rect }
  | { kind: "resize-selection"; handle: ResizeHandle; start: Point; initial: Rect }
  | { kind: "draw"; tool: Exclude<AnnotationTool, "text">; start: Point };

type TextDraft = {
  x: number;
  y: number;
  value: string;
};

const HANDLE_CURSORS: Record<ResizeHandle, string> = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};

function createDemoCaptureData(): {
  payload: ScreenshotCapturePayload;
  imageUrl: string;
} {
  const width = Math.max(900, window.innerWidth || 1280);
  const height = Math.max(600, window.innerHeight || 800);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#27272a";
    ctx.fillRect(140, 120, 560, 320);
    ctx.fillStyle = "#f4f4f5";
    ctx.font = "600 22px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText("SoloLab Screenshot Preview", 172, 172);
    ctx.fillStyle = "#a1a1aa";
    ctx.font = "400 15px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText("Drag to select an area, annotate with shapes, or translate text.", 172, 212);
    ctx.fillText(translate("screenshot.demoCaption"), 172, 246);
  }
  return {
    payload: {
      captureId: "browser-preview",
      displayId: "preview",
      logicalWidth: width,
      logicalHeight: height,
      scaleFactor: 1,
      isCursorDisplay: true,
      imageBytes: new Uint8Array(),
      defaultTargetLanguage: "auto",
      hasTranslateAiKey: false,
    },
    imageUrl: canvas.toDataURL("image/png"),
  };
}

function buildShapeAnnotation(
  id: string,
  tool: Exclude<AnnotationTool, "text" | "pen" | "mosaic">,
  start: Point,
  end: Point,
  shiftKey: boolean,
  color: string,
  strokeWidth: number,
): AnnotationItem {
  if (tool === "arrow") {
    const snapped = constrainShapePoint(start.x, start.y, end.x, end.y, "arrow", shiftKey);
    return {
      id,
      kind: "arrow",
      x1: start.x,
      y1: start.y,
      x2: snapped.x,
      y2: snapped.y,
      color,
      strokeWidth,
    };
  }
  const constrained = constrainShapePoint(start.x, start.y, end.x, end.y, "box", shiftKey);
  const x = Math.min(start.x, constrained.x);
  const y = Math.min(start.y, constrained.y);
  const width = Math.abs(constrained.x - start.x);
  const height = Math.abs(constrained.y - start.y);
  return {
    id,
    kind: tool,
    x,
    y,
    width,
    height,
    color,
    strokeWidth,
  };
}

/** 全屏截屏覆盖窗口页面：框选区域、标注形状/马赛克/文字、原位译文覆盖、下载与确认进剪贴板。 */
export function ScreenshotOverlayPage() {
  const { t } = useT();
  const [phase, setPhase] = useState<Phase>("loading");
  const [session, setSession] = useState<ScreenshotCapturePayload | null>(null);
  const [imageUrl, setImageUrl] = useState<string>("");
  const [sourceImage, setSourceImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState("");

  const [selection, setSelection] = useState<Rect | null>(null);
  const [cursorPoint, setCursorPoint] = useState<Point | null>(null);
  const [sampledHex, setSampledHex] = useState<string>("#000000");
  const [hoverCursor, setHoverCursor] = useState<string>("crosshair");

  const [activeTool, setActiveTool] = useState<AnnotationTool | null>(null);
  const [color, setColor] = useState<string>(ANNOTATION_COLORS[0]);
  const [strokeWidthIndex, setStrokeWidthIndex] = useState(1);
  const [mosaicSizeIndex, setMosaicSizeIndex] = useState(1);
  const [fontSizeIndex, setFontSizeIndex] = useState(1);

  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const [_redoStack, setRedoStack] = useState<AnnotationItem[]>([]);
  const [draftAnnotation, setDraftAnnotation] = useState<AnnotationItem | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);

  const [translation, setTranslation] = useState<TranslationOverlayState>({
    status: "idle",
    visible: false,
    targetLanguage: "auto",
    blocks: [],
  });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const [toolbarBoxSize, setToolbarBoxSize] = useState({ width: 480, height: 42 });
  const [subbarHeight, setSubbarHeight] = useState(0);

  const dragRef = useRef<DragState | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pixelSampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [toolbarWrapEl, setToolbarWrapEl] = useState<HTMLDivElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const colorCacheRef = useRef<ColorSampleCache>(new Map());
  const pixelatedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mosaicMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const claimedDisplayRef = useRef(false);
  const readySentRef = useRef(false);
  const translateRunRef = useRef(0);

  const strokeWidth = STROKE_WIDTHS[strokeWidthIndex] ?? STROKE_WIDTHS[1];
  const mosaicSize = MOSAIC_BRUSH_SIZES[mosaicSizeIndex] ?? MOSAIC_BRUSH_SIZES[1];
  const fontSize = TEXT_FONT_SIZES[fontSizeIndex] ?? TEXT_FONT_SIZES[1];

  // 初始化读取截屏会话图像并解码，完成后再通知主进程显窗以避免闪白。
  useEffect(() => {
    let active = true;
    let createdObjectUrl = "";

    const load = async () => {
      try {
        let payload: ScreenshotCapturePayload;
        let nextUrl = "";

        if (isDesktop) {
          const params = new URLSearchParams(window.location.search);
          const captureId = params.get("captureId") ?? "";
          const displayId = params.get("displayId") ?? "";
          if (!captureId || !displayId) {
            throw new Error(translate("screenshot.error.missingParams"));
          }
          payload = await desktop().screenshot.getSession(captureId, displayId);
          const blob = new Blob([new Uint8Array(payload.imageBytes)], { type: "image/png" });
          createdObjectUrl = URL.createObjectURL(blob);
          nextUrl = createdObjectUrl;
        } else {
          const demo = createDemoCaptureData();
          payload = demo.payload;
          nextUrl = demo.imageUrl;
        }

        const img = new Image();
        img.src = nextUrl;
        await img.decode();
        if (!active) return;

        pixelatedCanvasRef.current = createPixelatedCanvas(
          img,
          payload.logicalWidth,
          payload.logicalHeight,
        );
        const maskCanvas = document.createElement("canvas");
        maskCanvas.width = Math.max(1, Math.round(payload.logicalWidth));
        maskCanvas.height = Math.max(1, Math.round(payload.logicalHeight));
        mosaicMaskCanvasRef.current = maskCanvas;

        setSession(payload);
        setImageUrl(nextUrl);
        setSourceImage(img);
        if (payload.isCursorDisplay && payload.initialCursor) {
          setCursorPoint(payload.initialCursor);
        }
        setTranslation((prev) => ({
          ...prev,
          targetLanguage: payload.defaultTargetLanguage,
        }));
        setPhase("selecting");
      } catch (error) {
        if (!active) return;
        setLoadError(
          error instanceof Error ? error.message : translate("screenshot.error.loadFailed"),
        );
        if (isDesktop && !readySentRef.current) {
          const params = new URLSearchParams(window.location.search);
          const captureId = params.get("captureId") ?? "";
          const displayId = params.get("displayId") ?? "";
          if (captureId && displayId) {
            readySentRef.current = true;
            void desktop()
              .screenshot.ready(captureId, displayId)
              .catch(() => {});
          }
        }
      }
    };

    void load();
    return () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, []);

  // 首帧把底图与初始放大镜提交渲染两帧后，再通知主进程无感显窗，避免出现空白或半帧闪烁。
  useEffect(() => {
    if (!isDesktop || readySentRef.current) return;
    if (phase !== "selecting" || !session || !sourceImage || !imageUrl) return;
    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (cancelled || readySentRef.current) return;
        readySentRef.current = true;
        void desktop()
          .screenshot.ready(session.captureId, session.displayId)
          .catch(() => {});
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [imageUrl, phase, session, sourceImage]);

  // 测量悬浮工具栏和二级条的实际尺寸，用于边界自动翻转定位。
  useLayoutEffect(() => {
    if (!toolbarWrapEl) return;
    const measure = () => {
      const toolbarEl = toolbarWrapEl.querySelector<HTMLElement>('[role="toolbar"]');
      const rect = toolbarWrapEl.getBoundingClientRect();
      const barRect = toolbarEl?.getBoundingClientRect();
      if (barRect && barRect.width > 0 && barRect.height > 0) {
        setToolbarBoxSize({ width: Math.ceil(barRect.width), height: Math.ceil(barRect.height) });
        const extra = Math.max(0, Math.ceil(rect.height - barRect.height - 8));
        setSubbarHeight(extra);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(toolbarWrapEl);
    return () => observer.disconnect();
  }, [toolbarWrapEl]);

  // 渲染选区内部的原位译文与标注画布。
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || !session || !sourceImage) return;
    const dpr = session.scaleFactor || 1;
    const targetW = Math.max(1, Math.round(session.logicalWidth * dpr));
    const targetH = Math.max(1, Math.round(session.logicalHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!selection || selection.width < 1 || selection.height < 1) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.beginPath();
    ctx.rect(selection.x, selection.y, selection.width, selection.height);
    ctx.clip();

    if (translation.status === "ready" && translation.visible && translation.blocks.length > 0) {
      renderTranslationOverlay(
        ctx,
        sourceImage,
        selection,
        session.scaleFactor,
        translation.blocks,
        colorCacheRef.current,
      );
    }

    const itemsToDraw = draftAnnotation ? [...annotations, draftAnnotation] : annotations;
    if (itemsToDraw.length > 0 && pixelatedCanvasRef.current && mosaicMaskCanvasRef.current) {
      renderAnnotations(ctx, itemsToDraw, pixelatedCanvasRef.current, mosaicMaskCanvasRef.current);
    }

    ctx.restore();
  }, [annotations, draftAnnotation, selection, session, sourceImage, translation]);

  // 选区阶段同步更新放大镜像素网格与当前中心像素十六进制色值。
  useLayoutEffect(() => {
    if (phase !== "selecting" || !cursorPoint || !sourceImage || !session) return;
    const loupe = loupeCanvasRef.current;
    if (!loupe) return;
    const ctx = loupe.getContext("2d");
    if (!ctx) return;

    const sampleCells = 11;
    const half = Math.floor(sampleCells / 2);
    const spec = computeLoupeDrawSpec(
      Math.round(cursorPoint.x * session.scaleFactor),
      Math.round(cursorPoint.y * session.scaleFactor),
      { width: sourceImage.naturalWidth, height: sourceImage.naturalHeight },
      sampleCells,
      loupe.width,
    );

    let sampleCanvas = pixelSampleCanvasRef.current;
    if (!sampleCanvas) {
      sampleCanvas = document.createElement("canvas");
      sampleCanvas.width = 1;
      sampleCanvas.height = 1;
      pixelSampleCanvasRef.current = sampleCanvas;
    }
    const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    if (sampleCtx) {
      sampleCtx.clearRect(0, 0, 1, 1);
      sampleCtx.drawImage(sourceImage, spec.centerPx.x, spec.centerPx.y, 1, 1, 0, 0, 1, 1);
      const [r = 0, g = 0, b = 0] = sampleCtx.getImageData(0, 0, 1, 1).data;
      const nextHex = formatRgbHex(r, g, b);
      setSampledHex((prev) => (prev === nextHex ? prev : nextHex));
    }

    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, loupe.width, loupe.height);
    ctx.imageSmoothingEnabled = false;
    if (spec.src.width > 0 && spec.src.height > 0) {
      ctx.drawImage(
        sourceImage,
        spec.src.x,
        spec.src.y,
        spec.src.width,
        spec.src.height,
        spec.dst.x,
        spec.dst.y,
        spec.dst.width,
        spec.dst.height,
      );
    }

    // 绘制十字准星高亮中心像素。
    const cellPx = loupe.width / sampleCells;
    const centerStart = half * cellPx;
    ctx.strokeStyle = "rgba(59, 130, 246, 0.95)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(centerStart, centerStart, cellPx, cellPx);
  }, [cursorPoint, phase, session, sourceImage]);

  const claimCurrentDisplay = useCallback((payload: ScreenshotCapturePayload) => {
    if (claimedDisplayRef.current || !isDesktop) return;
    claimedDisplayRef.current = true;
    void desktop()
      .screenshot.claimDisplay(payload.captureId, payload.displayId)
      .catch(() => {});
  }, []);

  const commitTextDraft = useCallback((): AnnotationItem[] => {
    if (!textDraft) return annotations;
    const trimmed = textDraft.value.trim();
    setTextDraft(null);
    if (!trimmed) return annotations;
    const nextItem: AnnotationItem = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: "text",
      x: textDraft.x,
      y: textDraft.y,
      text: trimmed,
      color,
      fontSize,
    };
    const nextList = [...annotations, nextItem];
    setAnnotations(nextList);
    setRedoStack([]);
    return nextList;
  }, [annotations, color, fontSize, textDraft]);

  const handleCancel = useCallback(async () => {
    if (busy) return;
    if (isDesktop && session) {
      await desktop()
        .screenshot.cancel(session.captureId)
        .catch(() => {});
    } else {
      setPhase("selecting");
      setSelection(null);
      setAnnotations([]);
      setRedoStack([]);
      setActiveTool(null);
      setTranslation((prev) => ({ ...prev, status: "idle", visible: false, blocks: [] }));
    }
  }, [busy, session]);

  const handleConfirm = useCallback(async () => {
    if (
      busy ||
      !session ||
      !sourceImage ||
      !selection ||
      selection.width < 2 ||
      selection.height < 2
    ) {
      return;
    }
    const finalAnnotations = commitTextDraft();
    setBusy(true);
    setActionError("");
    try {
      const pngBytes = await exportCroppedPng({
        sourceImage,
        cropRect: selection,
        logicalWidth: session.logicalWidth,
        logicalHeight: session.logicalHeight,
        scaleFactor: session.scaleFactor,
        annotations: finalAnnotations,
        translationBlocks: translation.blocks,
        showTranslation: translation.status === "ready" && translation.visible,
        colorCache: colorCacheRef.current,
      });
      if (isDesktop) {
        await desktop().screenshot.copyAndClose(session.captureId, pngBytes);
      } else {
        setBusy(false);
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : translate("screenshot.error.copyFailed"),
      );
      setBusy(false);
    }
  }, [busy, commitTextDraft, selection, session, sourceImage, translation]);

  const handleDownload = useCallback(async () => {
    if (
      busy ||
      !session ||
      !sourceImage ||
      !selection ||
      selection.width < 2 ||
      selection.height < 2
    ) {
      return;
    }
    const finalAnnotations = commitTextDraft();
    setBusy(true);
    setActionError("");
    try {
      const pngBytes = await exportCroppedPng({
        sourceImage,
        cropRect: selection,
        logicalWidth: session.logicalWidth,
        logicalHeight: session.logicalHeight,
        scaleFactor: session.scaleFactor,
        annotations: finalAnnotations,
        translationBlocks: translation.blocks,
        showTranslation: translation.status === "ready" && translation.visible,
        colorCache: colorCacheRef.current,
      });
      if (isDesktop) {
        const res = await desktop().screenshot.saveImage(session.captureId, pngBytes);
        if (!res.saved) setBusy(false);
      } else {
        setBusy(false);
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : translate("screenshot.error.saveFailed"),
      );
      setBusy(false);
    }
  }, [busy, commitTextDraft, selection, session, sourceImage, translation]);

  const runTranslation = useCallback(
    async (targetLanguage: ScreenshotTargetLanguage) => {
      if (!session || !sourceImage || !selection || selection.width < 4 || selection.height < 4) {
        return;
      }
      if (!isDesktop) {
        setTranslation({
          status: "error",
          visible: false,
          targetLanguage,
          blocks: [],
          cropRect: selection,
          error: translate("screenshot.error.previewTranslate"),
        });
        return;
      }

      const runId = ++translateRunRef.current;
      const cropSnapshot = { ...selection };
      setTranslation({
        status: "loading",
        visible: false,
        targetLanguage,
        blocks: [],
        cropRect: cropSnapshot,
      });

      try {
        const rawPng = await exportRawCropPng(sourceImage, cropSnapshot, session.scaleFactor);
        const result = await desktop().screenshot.translate(session.captureId, {
          pngBytes: rawPng,
          targetLanguage,
        });
        if (translateRunRef.current !== runId) return;
        setTranslation({
          status: "ready",
          visible: result.blocks.length > 0,
          targetLanguage: result.targetLanguage,
          blocks: result.blocks,
          cropRect: cropSnapshot,
        });
      } catch (error) {
        if (translateRunRef.current !== runId) return;
        setTranslation({
          status: "error",
          visible: false,
          targetLanguage,
          blocks: [],
          cropRect: cropSnapshot,
          error:
            error instanceof Error ? error.message : translate("screenshot.error.translateFailed"),
        });
      }
    },
    [selection, session, sourceImage],
  );

  const handleTranslateClick = useCallback(() => {
    if (translation.status === "loading") {
      if (isDesktop && session) {
        void desktop()
          .screenshot.cancelTranslate(session.captureId)
          .catch(() => {});
      }
      translateRunRef.current += 1;
      setTranslation((prev) => ({ ...prev, status: "idle", visible: false }));
      return;
    }
    if (translation.status === "ready" && translation.blocks.length > 0) {
      setTranslation((prev) => ({ ...prev, visible: !prev.visible }));
      return;
    }
    void runTranslation(translation.targetLanguage);
  }, [
    runTranslation,
    session,
    translation.blocks.length,
    translation.status,
    translation.targetLanguage,
  ]);

  const handleUndo = useCallback(() => {
    if (textDraft) {
      setTextDraft(null);
      return;
    }
    setAnnotations((prev) => {
      if (prev.length === 0) return prev;
      const popped = prev[prev.length - 1];
      if (popped) {
        setRedoStack((r) => [...r, popped]);
      }
      return prev.slice(0, -1);
    });
  }, [textDraft]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      if (restored) {
        setAnnotations((items) => [...items, restored]);
      }
      return prev.slice(0, -1);
    });
  }, []);

  // 全局键盘快捷键：Esc 取消、Space 全屏、⌘Z/⇧⌘Z 撤销重做、⌘S 下载、Enter/⌘C 确认进剪贴板。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeKey(event)) return;

      const isTyping =
        textDraft !== null &&
        document.activeElement instanceof HTMLTextAreaElement &&
        document.activeElement === textAreaRef.current;

      if (event.key === "Escape") {
        event.preventDefault();
        if (textDraft) {
          setTextDraft(null);
          return;
        }
        if (activeTool) {
          setActiveTool(null);
          return;
        }
        void handleCancel();
        return;
      }

      if (isTyping) {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          commitTextDraft();
        }
        return;
      }

      if (phase === "selecting" && event.code === "Space" && session) {
        event.preventDefault();
        claimCurrentDisplay(session);
        setSelection({
          x: 0,
          y: 0,
          width: session.logicalWidth,
          height: session.logicalHeight,
        });
        setPhase("editing");
        return;
      }

      if (phase !== "editing") return;

      if (event.metaKey && !event.altKey && !event.ctrlKey) {
        const lower = event.key.toLowerCase();
        if (lower === "z" && event.shiftKey) {
          event.preventDefault();
          handleRedo();
          return;
        }
        if (lower === "z") {
          event.preventDefault();
          handleUndo();
          return;
        }
        if (lower === "s") {
          event.preventDefault();
          void handleDownload();
          return;
        }
        if (lower === "c") {
          event.preventDefault();
          void handleConfirm();
          return;
        }
      }

      if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        void handleConfirm();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTool,
    claimCurrentDisplay,
    commitTextDraft,
    handleCancel,
    handleConfirm,
    handleDownload,
    handleRedo,
    handleUndo,
    phase,
    session,
    textDraft,
  ]);

  const invalidateTranslationOnSelectionChange = useCallback(() => {
    if (translation.status === "idle") return;
    translateRunRef.current += 1;
    if (isDesktop && session) {
      void desktop()
        .screenshot.cancelTranslate(session.captureId)
        .catch(() => {});
    }
    setTranslation((prev) => ({
      ...prev,
      status: "idle",
      visible: false,
      blocks: [],
      error: undefined,
    }));
  }, [session, translation.status]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!session || busy || event.button !== 0) return;
    const pt = { x: event.clientX, y: event.clientY };
    setCursorPoint(pt);

    if (phase === "selecting") {
      dragRef.current = { kind: "new-selection", start: pt };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    if (phase !== "editing" || !selection) return;

    if (activeTool === null) {
      const hit = hitTestHandle(pt, selection);
      if (hit === "move") {
        dragRef.current = { kind: "move-selection", start: pt, initial: selection };
        event.currentTarget.setPointerCapture(event.pointerId);
      } else if (hit) {
        dragRef.current = {
          kind: "resize-selection",
          handle: hit,
          start: pt,
          initial: selection,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }

    // 处于文本编辑时点击画布先提交之前的文字。
    if (activeTool === "text") {
      if (textDraft) {
        commitTextDraft();
        return;
      }
      const inside =
        pt.x >= selection.x &&
        pt.x <= selection.x + selection.width &&
        pt.y >= selection.y &&
        pt.y <= selection.y + selection.height;
      if (!inside) return;
      const clampedX = clamp(
        pt.x,
        selection.x + 2,
        Math.max(selection.x + 2, selection.x + selection.width - 80),
      );
      const clampedY = clamp(
        pt.y,
        selection.y + 2,
        Math.max(selection.y + 2, selection.y + selection.height - 28),
      );
      setTextDraft({ x: clampedX, y: clampedY, value: "" });
      requestAnimationFrame(() => textAreaRef.current?.focus());
      return;
    }

    // 在选区内部启动形状、画笔或马赛克绘制。
    const clampedPt = {
      x: clamp(pt.x, selection.x, selection.x + selection.width),
      y: clamp(pt.y, selection.y, selection.y + selection.height),
    };
    const draftId = `ann-draft`;
    if (activeTool === "pen") {
      setDraftAnnotation({
        id: draftId,
        kind: "pen",
        points: [clampedPt],
        color,
        strokeWidth,
      });
    } else if (activeTool === "mosaic") {
      setDraftAnnotation({
        id: draftId,
        kind: "mosaic",
        points: [clampedPt],
        brushSize: mosaicSize,
      });
    } else {
      setDraftAnnotation(
        buildShapeAnnotation(
          draftId,
          activeTool,
          clampedPt,
          clampedPt,
          event.shiftKey,
          color,
          strokeWidth,
        ),
      );
    }

    dragRef.current = { kind: "draw", tool: activeTool, start: clampedPt };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!session) return;
    const pt = { x: event.clientX, y: event.clientY };
    setCursorPoint(pt);

    const drag = dragRef.current;
    const bounds = { width: session.logicalWidth, height: session.logicalHeight };

    if (!drag) {
      if (phase === "editing" && selection && activeTool === null) {
        const hit = hitTestHandle(pt, selection);
        setHoverCursor(hit === "move" ? "move" : hit ? HANDLE_CURSORS[hit] : "default");
      } else {
        setHoverCursor(activeTool === "text" ? "text" : "crosshair");
      }
      return;
    }

    if (drag.kind === "new-selection") {
      const next = normalizeRect(drag.start.x, drag.start.y, pt.x, pt.y, bounds);
      setSelection(next);
      return;
    }

    if (drag.kind === "move-selection") {
      const next = moveRect(drag.initial, pt.x - drag.start.x, pt.y - drag.start.y, bounds);
      if (next.x !== drag.initial.x || next.y !== drag.initial.y) {
        invalidateTranslationOnSelectionChange();
      }
      setSelection(next);
      return;
    }

    if (drag.kind === "resize-selection") {
      const next = resizeRect(
        drag.initial,
        drag.handle,
        pt.x - drag.start.x,
        pt.y - drag.start.y,
        bounds,
      );
      invalidateTranslationOnSelectionChange();
      setSelection(next);
      return;
    }

    if (drag.kind === "draw" && selection) {
      const clampedPt = {
        x: clamp(pt.x, selection.x, selection.x + selection.width),
        y: clamp(pt.y, selection.y, selection.y + selection.height),
      };
      if (drag.tool === "pen" || drag.tool === "mosaic") {
        setDraftAnnotation((prev) => {
          if (!prev || (prev.kind !== "pen" && prev.kind !== "mosaic")) return prev;
          const last = prev.points[prev.points.length - 1];
          if (last && Math.hypot(clampedPt.x - last.x, clampedPt.y - last.y) < 1.5) {
            return prev;
          }
          return { ...prev, points: [...prev.points, clampedPt] };
        });
      } else {
        setDraftAnnotation(
          buildShapeAnnotation(
            "ann-draft",
            drag.tool,
            drag.start,
            clampedPt,
            event.shiftKey,
            color,
            strokeWidth,
          ),
        );
      }
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (drag.kind === "new-selection") {
      if (!session) return;
      const next = normalizeRect(drag.start.x, drag.start.y, event.clientX, event.clientY, {
        width: session.logicalWidth,
        height: session.logicalHeight,
      });
      if (next.width >= 4 && next.height >= 4) {
        claimCurrentDisplay(session);
        setSelection(next);
        setPhase("editing");
      } else {
        setSelection(null);
      }
      return;
    }

    if (drag.kind === "draw" && draftAnnotation) {
      const shouldCommit =
        draftAnnotation.kind === "pen" || draftAnnotation.kind === "mosaic"
          ? draftAnnotation.points.length >= 1
          : draftAnnotation.kind === "arrow"
            ? Math.hypot(
                draftAnnotation.x2 - draftAnnotation.x1,
                draftAnnotation.y2 - draftAnnotation.y1,
              ) >= 3
            : draftAnnotation.kind === "rect" || draftAnnotation.kind === "ellipse"
              ? draftAnnotation.width >= 3 || draftAnnotation.height >= 3
              : false;

      if (shouldCommit) {
        const finalItem: AnnotationItem = {
          ...draftAnnotation,
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        };
        setAnnotations((prev) => [...prev, finalItem]);
        setRedoStack([]);
      }
      setDraftAnnotation(null);
    }
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!session || busy) return;
    if (phase === "selecting") {
      claimCurrentDisplay(session);
      setSelection({
        x: 0,
        y: 0,
        width: session.logicalWidth,
        height: session.logicalHeight,
      });
      setPhase("editing");
      return;
    }
    if (phase === "editing" && activeTool === null && selection) {
      const inside =
        event.clientX >= selection.x &&
        event.clientX <= selection.x + selection.width &&
        event.clientY >= selection.y &&
        event.clientY <= selection.y + selection.height;
      if (inside) {
        void handleConfirm();
      }
    }
  };

  if (loadError) {
    return (
      <div className="fixed inset-0 grid place-items-center bg-black/70 p-6 text-white select-none">
        <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-white/15 bg-zinc-900/95 p-5 text-center shadow-2xl">
          <p className="m-0 text-sm">{loadError}</p>
          <button
            type="button"
            onClick={() => void handleCancel()}
            className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium hover:bg-white/25"
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    );
  }

  if (!session || !imageUrl) {
    return <div className="fixed inset-0 bg-transparent" />;
  }

  const viewport = { width: session.logicalWidth, height: session.logicalHeight };
  const toolbarPos =
    phase === "editing" && selection
      ? computeToolbarPosition(selection, toolbarBoxSize, subbarHeight, viewport)
      : null;

  const loupeOffset = cursorPoint
    ? computeLoupePosition(cursorPoint, { width: 112, height: 152 }, viewport)
    : null;

  const handlePositions: Array<{ name: ResizeHandle; x: number; y: number }> = selection
    ? [
        { name: "nw", x: selection.x, y: selection.y },
        { name: "n", x: selection.x + selection.width / 2, y: selection.y },
        { name: "ne", x: selection.x + selection.width, y: selection.y },
        { name: "e", x: selection.x + selection.width, y: selection.y + selection.height / 2 },
        { name: "se", x: selection.x + selection.width, y: selection.y + selection.height },
        { name: "s", x: selection.x + selection.width / 2, y: selection.y + selection.height },
        { name: "sw", x: selection.x, y: selection.y + selection.height },
        { name: "w", x: selection.x, y: selection.y + selection.height / 2 },
      ]
    : [];

  return (
    <div
      role="application"
      aria-label={t("screenshot.canvasAria")}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => {
        if (phase === "selecting" && !dragRef.current) {
          setCursorPoint(null);
        }
      }}
      onDoubleClick={handleDoubleClick}
      onContextMenu={(event) => {
        event.preventDefault();
        if (phase === "selecting") void handleCancel();
      }}
      style={{ cursor: phase === "selecting" ? "crosshair" : hoverCursor }}
      className="fixed inset-0 overflow-hidden select-none"
    >
      {/* 冻结桌面底层画面 */}
      <img
        src={imageUrl}
        alt=""
        draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full object-fill"
      />

      {/* 仅在框出选区后渲染外侧四片暗色遮罩；未框选时保持原桌面画面，激活过程无感无闪烁。 */}
      {selection && selection.width > 0 && selection.height > 0 && (
        <>
          <div
            className="pointer-events-none absolute top-0 right-0 left-0 bg-black/45"
            style={{ height: selection.y }}
          />
          <div
            className="pointer-events-none absolute right-0 bottom-0 left-0 bg-black/45"
            style={{ top: selection.y + selection.height }}
          />
          <div
            className="pointer-events-none absolute left-0 bg-black/45"
            style={{
              top: selection.y,
              width: selection.x,
              height: selection.height,
            }}
          />
          <div
            className="pointer-events-none absolute right-0 bg-black/45"
            style={{
              top: selection.y,
              left: selection.x + selection.width,
              height: selection.height,
            }}
          />
        </>
      )}

      {/* 原位译文与标注预览画布 */}
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* 选区高亮边框、尺寸角标与 8 个调整锚点 */}
      {selection && (
        <>
          <div
            className="pointer-events-none absolute border-[1.5px] border-blue-500"
            style={{
              left: selection.x,
              top: selection.y,
              width: selection.width,
              height: selection.height,
            }}
          />
          <div
            className="pointer-events-none absolute rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] text-white backdrop-blur-xs"
            style={{
              left: Math.max(8, selection.x),
              top: selection.y >= 26 ? selection.y - 24 : selection.y + 6,
            }}
          >
            {Math.round(selection.width * session.scaleFactor)} ×{" "}
            {Math.round(selection.height * session.scaleFactor)}
          </div>

          {phase === "editing" &&
            activeTool === null &&
            handlePositions.map((h) => (
              <div
                key={h.name}
                className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-blue-500 bg-white shadow-xs"
                style={{ left: h.x, top: h.y }}
              />
            ))}
        </>
      )}

      {/* 文字工具原位输入框 */}
      {textDraft && selection && (
        <textarea
          ref={textAreaRef}
          value={textDraft.value}
          rows={1}
          placeholder={t("screenshot.textPlaceholder")}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => {
            setTextDraft({ ...textDraft, value: event.target.value });
            event.target.style.height = "auto";
            event.target.style.height = `${event.target.scrollHeight}px`;
          }}
          onBlur={() => commitTextDraft()}
          style={{
            left: textDraft.x,
            top: textDraft.y,
            color,
            fontSize,
            lineHeight: 1.3,
            maxWidth: Math.max(80, selection.x + selection.width - textDraft.x - 4),
          }}
          className="absolute z-20 min-w-24 resize-none overflow-hidden rounded border border-blue-500/80 bg-black/25 px-1.5 py-0.5 font-medium outline-none placeholder:text-white/60"
        />
      )}

      {/* 框选阶段跟随光标的像素放大镜（色块 + 十六进制色值 + 屏幕坐标 / 选区尺寸） */}
      {phase === "selecting" && cursorPoint && loupeOffset && (
        <div
          className="pointer-events-none fixed z-30 flex flex-col overflow-hidden rounded-lg border border-white/25 bg-black/85 shadow-xl"
          style={{ left: loupeOffset.x, top: loupeOffset.y }}
        >
          <canvas ref={loupeCanvasRef} width={110} height={110} className="block size-27.5" />
          <div className="flex flex-col gap-0.5 border-t border-white/15 px-2 py-1 font-mono text-[10px] leading-tight text-white/90 tabular-nums">
            <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-[2px] border border-white/35"
                style={{ backgroundColor: sampledHex }}
              />
              <span>{sampledHex}</span>
            </div>
            <div className="text-center whitespace-nowrap text-white/75">
              {selection
                ? `${Math.round(selection.width * session.scaleFactor)} × ${Math.round(selection.height * session.scaleFactor)}`
                : `${Math.round(cursorPoint.x)}, ${Math.round(cursorPoint.y)}`}
            </div>
          </div>
        </div>
      )}

      {/* 悬浮工具栏 */}
      {phase === "editing" && toolbarPos && (
        <div
          ref={setToolbarWrapEl}
          className="fixed z-30 flex flex-col items-end gap-1.5"
          style={{ left: toolbarPos.x, top: toolbarPos.y }}
        >
          <ScreenshotToolbar
            activeTool={activeTool}
            color={color}
            strokeWidthIndex={strokeWidthIndex}
            mosaicSizeIndex={mosaicSizeIndex}
            fontSizeIndex={fontSizeIndex}
            canUndo={annotations.length > 0 || textDraft !== null}
            busy={busy}
            placement={toolbarPos.placement}
            translation={translation}
            hasTranslateAiKey={session.hasTranslateAiKey}
            onSelectTool={(tool) => {
              if (textDraft) commitTextDraft();
              setActiveTool((prev) => (prev === tool ? null : tool));
            }}
            onChangeColor={setColor}
            onChangeSizeIndex={(index) => {
              if (activeTool === "mosaic") setMosaicSizeIndex(index);
              else if (activeTool === "text") setFontSizeIndex(index);
              else setStrokeWidthIndex(index);
            }}
            onTranslate={handleTranslateClick}
            onCancelTranslate={handleTranslateClick}
            onToggleTranslationVisible={(visible) =>
              setTranslation((prev) => ({ ...prev, visible }))
            }
            onChangeTargetLanguage={(lang) => void runTranslation(lang)}
            onRetranslate={() => void runTranslation(translation.targetLanguage)}
            onOpenAiSettings={() => {
              if (isDesktop) {
                void desktop()
                  .screenshot.openSettings(session.captureId, "/settings/ai")
                  .catch(() => {});
              }
            }}
            onUndo={handleUndo}
            onDownload={() => void handleDownload()}
            onCancel={() => void handleCancel()}
            onConfirm={() => void handleConfirm()}
          />
          {actionError && (
            <div
              role="alert"
              onPointerDown={(event) => event.stopPropagation()}
              className="rounded-md border border-destructive/40 bg-popover/95 px-2.5 py-1 text-xs text-red-600 shadow-md dark:text-red-400"
            >
              {actionError}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
