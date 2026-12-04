import { useSyncExternalStore } from "react";
import { syncWindowTheme } from "./desktop.ts";
import { isDesktop } from "./platform.ts";

export const PREFERENCES_KEY = "sololab.preferences";
export type CodingDefaultPermission = "agent" | "default" | "accept-edits" | "auto" | "plan";
export type Preferences = {
  theme: "system" | "light" | "dark";
  codingFollowUp: "steer" | "queue";
  codingRestoreLastSession: boolean;
  codingDefaultPermission: CodingDefaultPermission;
  codingDesktopNotifications: boolean;
  codingDesktopNotificationSound: boolean;
};
export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  codingFollowUp: "queue",
  codingRestoreLastSession: true,
  codingDefaultPermission: "agent",
  codingDesktopNotifications: true,
  codingDesktopNotificationSound: true,
};

const VALID_CODING_DEFAULT_PERMISSIONS = new Set<CodingDefaultPermission>([
  "agent",
  "default",
  "accept-edits",
  "auto",
  "plan",
]);

export function parsePreferences(raw: string | null): Preferences {
  try {
    const value = JSON.parse(raw ?? "null");
    const codingDefaultPermission =
      typeof value?.codingDefaultPermission === "string" &&
      VALID_CODING_DEFAULT_PERMISSIONS.has(value.codingDefaultPermission as CodingDefaultPermission)
        ? (value.codingDefaultPermission as CodingDefaultPermission)
        : "agent";
    return {
      theme: value?.theme === "light" || value?.theme === "dark" ? value.theme : "system",
      codingFollowUp: value?.codingFollowUp === "steer" ? "steer" : "queue",
      codingRestoreLastSession:
        typeof value?.codingRestoreLastSession === "boolean"
          ? value.codingRestoreLastSession
          : true,
      codingDefaultPermission,
      codingDesktopNotifications:
        typeof value?.codingDesktopNotifications === "boolean"
          ? value.codingDesktopNotifications
          : true,
      codingDesktopNotificationSound:
        typeof value?.codingDesktopNotificationSound === "boolean"
          ? value.codingDesktopNotificationSound
          : true,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function read(): Preferences {
  try {
    return parsePreferences(localStorage.getItem(PREFERENCES_KEY));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}
let current = read();
const listeners = new Set<() => void>();
const darkQuery =
  typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : undefined;

/** 照 shadcn 的做法，深色就给 <html> 加 .dark。「跟随系统」看系统当前的深浅色。 */
export function isDarkTheme(theme: Preferences["theme"], systemDark: boolean): boolean {
  return theme === "dark" || (theme === "system" && systemDark);
}

function apply() {
  document.documentElement.classList.toggle(
    "dark",
    isDarkTheme(current.theme, darkQuery?.matches ?? false),
  );
  // Mac App 里，红绿灯和窗口外观跟的是窗口自己的设置，不看网页的 .dark，要单独同步。
  if (isDesktop) void syncWindowTheme(current.theme).catch(() => {});
}

if (typeof window !== "undefined") {
  apply();
  // 「跟随系统」时，系统切换深浅色要跟着切。
  darkQuery?.addEventListener("change", () => {
    if (current.theme === "system") apply();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== PREFERENCES_KEY && event.key !== null) return;
    current = read();
    apply();
    for (const listener of listeners) listener();
  });
}
export function setPreferences(patch: Partial<Preferences>) {
  const next = { ...current, ...patch };
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
  current = next;
  apply();
  for (const listener of listeners) listener();
}
export function getPreferences() {
  return current;
}
export function usePreferences() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPreferences,
    () => DEFAULT_PREFERENCES,
  );
}
export function isImeKey(event: { isComposing: boolean; keyCode?: number }) {
  // macOS WebKit 可能在选词的 keydown 之前结束 composition，此时按键码仍为 229。
  return event.isComposing || event.keyCode === 229;
}

export function shouldSendOnEnter(event: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode?: number;
}) {
  return event.key === "Enter" && !event.shiftKey && !isImeKey(event);
}
