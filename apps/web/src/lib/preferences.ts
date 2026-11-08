import { useSyncExternalStore } from "react";
import { isDesktop } from "./platform.ts";

export const PREFERENCES_KEY = "sololab.preferences";
export type Preferences = {
  theme: "system" | "light" | "dark";
  notifications: boolean;
  codingFollowUp: "steer" | "queue";
};
export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  notifications: false,
  codingFollowUp: "steer",
};

export function parsePreferences(raw: string | null): Preferences {
  try {
    const value = JSON.parse(raw ?? "null");
    return {
      theme: value?.theme === "light" || value?.theme === "dark" ? value.theme : "system",
      notifications: value?.notifications === true,
      codingFollowUp: value?.codingFollowUp === "queue" ? "queue" : "steer",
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
function apply() {
  if (current.theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = current.theme;
  if (isDesktop) void syncWindowTheme(current.theme);
}

/**
 * Mac App 里，窗口底下的系统磨砂材质跟的是窗口自己的外观，不看网页的 data-theme。
 * 不同步的话，系统是深色、App 选了浅色时，外面一圈玻璃还是深色的。
 * 「跟随系统」传 null，让窗口回到跟系统走。
 */
async function syncWindowTheme(theme: Preferences["theme"]) {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setTheme(theme === "system" ? null : theme);
}
if (typeof window !== "undefined") {
  apply();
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
