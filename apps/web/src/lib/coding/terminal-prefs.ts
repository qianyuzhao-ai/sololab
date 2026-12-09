import { useSyncExternalStore } from "react";
import type { MessageKey } from "../i18n/index.ts";

export const TERMINAL_SETTINGS_KEY = "sololab.coding.terminalSettings";

export const TERMINAL_CURSOR_STYLE_LABEL_KEYS = {
  block: "coding.terminal.cursor.block",
  underline: "coding.terminal.cursor.underline",
  bar: "coding.terminal.cursor.bar",
} as const satisfies Record<string, MessageKey>;

export const TERMINAL_CURSOR_STYLE_OPTIONS = ["block", "underline", "bar"] as const;
export const TERMINAL_SCROLLBACK_OPTIONS = [1000, 5000, 10000, 50000] as const;

export type TerminalCursorStyle = (typeof TERMINAL_CURSOR_STYLE_OPTIONS)[number];

export type TerminalSettings = {
  cursorStyle: TerminalCursorStyle;
  cursorBlink: boolean;
  copyOnSelect: boolean;
  scrollback: number;
};

const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  cursorStyle: "block",
  cursorBlink: true,
  copyOnSelect: false,
  scrollback: 10000,
};

export function readTerminalSettings(): TerminalSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(TERMINAL_SETTINGS_KEY) ?? "null");
    return {
      cursorStyle:
        stored?.cursorStyle === "underline" || stored?.cursorStyle === "bar"
          ? stored.cursorStyle
          : DEFAULT_TERMINAL_SETTINGS.cursorStyle,
      cursorBlink: typeof stored?.cursorBlink === "boolean" ? stored.cursorBlink : true,
      copyOnSelect: stored?.copyOnSelect === true,
      scrollback: (TERMINAL_SCROLLBACK_OPTIONS as readonly number[]).includes(stored?.scrollback)
        ? stored.scrollback
        : DEFAULT_TERMINAL_SETTINGS.scrollback,
    };
  } catch {
    return DEFAULT_TERMINAL_SETTINGS;
  }
}

let currentTerminalSettings: TerminalSettings =
  typeof window !== "undefined" ? readTerminalSettings() : DEFAULT_TERMINAL_SETTINGS;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function setTerminalSettings(
  updater: Partial<TerminalSettings> | ((current: TerminalSettings) => TerminalSettings),
) {
  const next =
    typeof updater === "function"
      ? updater(currentTerminalSettings)
      : { ...currentTerminalSettings, ...updater };
  currentTerminalSettings = next;
  try {
    localStorage.setItem(TERMINAL_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // 存储不可用时，设置仍应用到当前终端。
  }
  notify();
}

export function useTerminalSettings(): readonly [TerminalSettings, typeof setTerminalSettings] {
  const snapshot = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => currentTerminalSettings,
    () => DEFAULT_TERMINAL_SETTINGS,
  );
  return [snapshot, setTerminalSettings] as const;
}
