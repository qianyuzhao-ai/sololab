import type { ScreenshotTargetLanguage } from "./ai.ts";

export const DEFAULT_SCREENSHOT_SHORTCUT = "Alt+Command+A";

export type ScreenshotPermissionStatus =
  | "granted"
  | "denied"
  | "restricted"
  | "not-determined"
  | "unknown";

export type ScreenshotSettings = {
  enabled: boolean;
  shortcut: string;
  shortcutRegistered: boolean;
  shortcutConflict?: string;
  saveDir?: string;
};

export type ScreenshotSettingsInput = {
  enabled: boolean;
  shortcut: string;
  saveDir?: string;
};

export type ScreenshotCapturePayload = {
  captureId: string;
  displayId: string;
  logicalWidth: number;
  logicalHeight: number;
  scaleFactor: number;
  isCursorDisplay: boolean;
  /** 触发截屏瞬间光标在当前屏幕内的逻辑坐标，用于首帧直接出现放大镜。 */
  initialCursor?: { x: number; y: number };
  imageBytes: Uint8Array;
  defaultTargetLanguage: ScreenshotTargetLanguage;
  hasTranslateAiKey: boolean;
};

/** 归一化图片坐标（左上角为原点，范围 0 ~ 1）。 */
export type ScreenshotOcrBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ScreenshotTranslateBlock = {
  id: string;
  originalText: string;
  translatedText: string;
  bbox: ScreenshotOcrBox;
  lineCount: number;
};

export type ScreenshotTranslateRequest = {
  pngBytes: Uint8Array;
  targetLanguage?: ScreenshotTargetLanguage;
};

export type ScreenshotTranslateResult = {
  blocks: ScreenshotTranslateBlock[];
  engine: "vision-ocr" | "vision-llm";
  targetLanguage: ScreenshotTargetLanguage;
};

export type ScreenshotStartResult =
  | { ok: true }
  | { ok: false; reason: "busy" | "permission-denied" | "failed"; message?: string };

export type ScreenshotSaveResult = { saved: true; filePath: string } | { saved: false };

export type ScreenshotStartOptions = {
  hideTray?: boolean;
};

const MODIFIER_ALIASES: Record<string, { canonical: string; glyph: string; order: number }> = {
  control: { canonical: "Control", glyph: "⌃", order: 0 },
  ctrl: { canonical: "Control", glyph: "⌃", order: 0 },
  alt: { canonical: "Alt", glyph: "⌥", order: 1 },
  option: { canonical: "Alt", glyph: "⌥", order: 1 },
  shift: { canonical: "Shift", glyph: "⇧", order: 2 },
  command: { canonical: "Command", glyph: "⌘", order: 3 },
  cmd: { canonical: "Command", glyph: "⌘", order: 3 },
  commandorcontrol: { canonical: "CommandOrControl", glyph: "⌘", order: 3 },
  cmdorctrl: { canonical: "CommandOrControl", glyph: "⌘", order: 3 },
  super: { canonical: "Super", glyph: "⌘", order: 3 },
};

const VALID_MAIN_KEYS = new Set([
  "Space",
  "Tab",
  "Enter",
  "Return",
  "Escape",
  "Esc",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Up",
  "Down",
  "Left",
  "Right",
  "Plus",
  "Minus",
  "Comma",
  "Period",
  "Slash",
  "Backslash",
  "BracketLeft",
  "BracketRight",
  "Semicolon",
  "Quote",
  "Backquote",
  "-",
  "=",
  "[",
  "]",
  ";",
  "'",
  ",",
  ".",
  "/",
  "\\",
  "`",
]);

const KEY_DISPLAY_GLYPHS: Record<string, string> = {
  space: "Space",
  enter: "↩",
  return: "↩",
  escape: "Esc",
  esc: "Esc",
  backspace: "⌫",
  delete: "⌦",
  tab: "⇥",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  plus: "+",
  minus: "-",
  comma: ",",
  period: ".",
  slash: "/",
  backslash: "\\",
  bracketleft: "[",
  bracketright: "]",
  semicolon: ";",
  quote: "'",
  backquote: "`",
};

function isValidMainKey(token: string): boolean {
  if (/^[A-Z0-9]$/.test(token)) return true;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(token)) return true;
  return VALID_MAIN_KEYS.has(token);
}

/** 校验 Electron 全局快捷键字符串（至少一个修饰键 + 一个主键）。 */
export function isValidScreenshotAccelerator(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  const parts = trimmed.split("+").map((part) => part.trim());
  if (parts.length < 2 || parts.some((part) => !part)) return false;

  const mainKey = parts[parts.length - 1];
  if (!mainKey || !isValidMainKey(mainKey)) return false;

  const seenModifiers = new Set<string>();
  for (let i = 0; i < parts.length - 1; i += 1) {
    const mod = MODIFIER_ALIASES[parts[i]?.toLowerCase() ?? ""];
    if (!mod) return false;
    if (seenModifiers.has(mod.canonical)) return false;
    seenModifiers.add(mod.canonical);
  }
  return seenModifiers.size > 0;
}

/** 将 `Alt+Command+A` 等 Electron 快捷键格式化成适合 `<KbdGroup>` 展示的按键符号数组。 */
export function formatShortcutForDisplay(accelerator: string): string[] {
  const parts = accelerator
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];
  if (parts.length === 1) {
    const key = parts[0] ?? "";
    return [KEY_DISPLAY_GLYPHS[key.toLowerCase()] ?? key.toUpperCase()];
  }

  const modifiers: Array<{ glyph: string; order: number }> = [];
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i] ?? "";
    const mapped = MODIFIER_ALIASES[part.toLowerCase()];
    if (mapped) {
      if (!modifiers.some((item) => item.order === mapped.order)) {
        modifiers.push({ glyph: mapped.glyph, order: mapped.order });
      }
    } else {
      modifiers.push({ glyph: part, order: 99 });
    }
  }
  modifiers.sort((a, b) => a.order - b.order);

  const rawMain = parts[parts.length - 1] ?? "";
  const mainDisplay = KEY_DISPLAY_GLYPHS[rawMain.toLowerCase()] ?? rawMain.toUpperCase();
  return [...modifiers.map((item) => item.glyph), mainDisplay];
}
