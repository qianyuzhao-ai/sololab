import type { AppLocale } from "@sololab/desktop/api";

export const canvasZhCN = {
  "canvas.loading": "正在加载画布…",
  "canvas.sidebarAria": "画布列表",
  "canvas.title": "画布",
  "canvas.browserPreviewHint": "浏览器预览模式（多画布保存与 MCP 同步在 Mac App 中可用）",
  "canvas.untitled": "未命名画布",
  "canvas.new": "新建画布",
  "canvas.empty": "暂无画布",
  "canvas.rename": "重命名画布",
  "canvas.delete": "删除画布",
  "canvas.deleteConfirmTitle": "删除画布「{title}」？",
  "canvas.deleteConfirmDescription": "删除后无法恢复。",
  "canvas.deleteConfirmDescriptionWithCount": "这张画布里还有 {count} 个元素，删除后无法恢复。",
  "canvas.deleteConfirmAction": "删除",
  "canvas.error.save": "保存画布失败",
  "canvas.error.load": "读取画布失败",
  "canvas.error.create": "新建画布失败",
  "canvas.error.rename": "重命名失败",
  "canvas.error.delete": "删除画布失败",
} as const;

export type CanvasMessageKey = keyof typeof canvasZhCN;

export const canvasEn = {
  "canvas.loading": "Loading canvas…",
  "canvas.sidebarAria": "Canvas list",
  "canvas.title": "Canvas",
  "canvas.browserPreviewHint":
    "Browser preview mode (multi-canvas storage and MCP sync are available in the Mac app)",
  "canvas.untitled": "Untitled Canvas",
  "canvas.new": "New canvas",
  "canvas.empty": "No canvases yet",
  "canvas.rename": "Rename canvas",
  "canvas.delete": "Delete canvas",
  "canvas.deleteConfirmTitle": 'Delete "{title}"?',
  "canvas.deleteConfirmDescription":
    "This canvas will be permanently deleted and cannot be recovered.",
  "canvas.deleteConfirmDescriptionWithCount":
    "This canvas contains {count} elements. Deleting it cannot be undone.",
  "canvas.deleteConfirmAction": "Delete",
  "canvas.error.save": "Could not save canvas",
  "canvas.error.load": "Could not load canvas",
  "canvas.error.create": "Could not create canvas",
  "canvas.error.rename": "Could not rename canvas",
  "canvas.error.delete": "Could not delete canvas",
} as const satisfies Record<CanvasMessageKey, string>;

export const canvasMessages: Record<AppLocale, Record<CanvasMessageKey, string>> = {
  "zh-CN": canvasZhCN,
  en: canvasEn,
};
