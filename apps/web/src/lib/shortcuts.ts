import { isImeKey } from "./preferences.ts";

export type AppShortcut =
  | "toggle-left-sidebar"
  | "toggle-right-sidebar"
  | "toggle-settings"
  | "switch-coding"
  | "switch-notes"
  | "switch-canvas";

type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  | "key"
  | "code"
  | "metaKey"
  | "ctrlKey"
  | "altKey"
  | "shiftKey"
  | "defaultPrevented"
  | "repeat"
  | "isComposing"
> & {
  keyCode?: number;
};

/**
 * 匹配全局 macOS 快捷键（Command + 键）。
 * 用 code 兜底，避免中文输入法下 `[`、`]`、`,` 被映射成 `【`、`】`、`，` 时失效。
 */
export function matchAppShortcut(event: ShortcutKeyEvent): AppShortcut | undefined {
  if (event.defaultPrevented || event.repeat || isImeKey(event)) return undefined;
  if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return undefined;

  if (event.code === "BracketLeft" || event.key === "[") return "toggle-left-sidebar";
  if (event.code === "BracketRight" || event.key === "]") return "toggle-right-sidebar";
  if (event.code === "Comma" || event.key === ",") return "toggle-settings";
  if (event.code === "Digit1" || event.key === "1") return "switch-coding";
  if (event.code === "Digit2" || event.key === "2") return "switch-notes";
  if (event.code === "Digit3" || event.key === "3") return "switch-canvas";

  return undefined;
}
