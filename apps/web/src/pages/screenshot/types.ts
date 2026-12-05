import type { ScreenshotTargetLanguage, ScreenshotTranslateBlock } from "@sololab/desktop/api";

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Point = {
  x: number;
  y: number;
};

export type Size = {
  width: number;
  height: number;
};

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export type AnnotationTool = "rect" | "ellipse" | "arrow" | "pen" | "mosaic" | "text";

export type AnnotationItem =
  | {
      id: string;
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      strokeWidth: number;
    }
  | {
      id: string;
      kind: "ellipse";
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      strokeWidth: number;
    }
  | {
      id: string;
      kind: "arrow";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      strokeWidth: number;
    }
  | {
      id: string;
      kind: "pen";
      points: Point[];
      color: string;
      strokeWidth: number;
    }
  | {
      id: string;
      kind: "mosaic";
      points: Point[];
      brushSize: number;
    }
  | {
      id: string;
      kind: "text";
      x: number;
      y: number;
      text: string;
      color: string;
      fontSize: number;
    };

export type TranslationStatus = "idle" | "loading" | "ready" | "error";

export type TranslationOverlayState = {
  status: TranslationStatus;
  visible: boolean;
  targetLanguage: ScreenshotTargetLanguage;
  blocks: ScreenshotTranslateBlock[];
  error?: string;
  cropRect?: Rect;
};

export const ANNOTATION_COLORS = [
  "#ef4444",
  "#f59e0b",
  "#22c55e",
  "#3b82f6",
  "#111827",
  "#ffffff",
] as const;

export const STROKE_WIDTHS = [2, 4, 7] as const;
export const MOSAIC_BRUSH_SIZES = [14, 24, 38] as const;
export const TEXT_FONT_SIZES = [14, 20, 28] as const;
