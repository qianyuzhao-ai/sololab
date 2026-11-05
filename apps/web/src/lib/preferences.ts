import { useSyncExternalStore } from "react";

export const PREFERENCES_KEY = "sololab.preferences";
export type Preferences = {
  theme: "system" | "light" | "dark";
  sendMode: "enter" | "modifier-enter";
  notifications: boolean;
};
export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  sendMode: "enter",
  notifications: false,
};

export function parsePreferences(raw: string | null): Preferences {
  try {
    const value = JSON.parse(raw ?? "null");
    return {
      theme: value?.theme === "light" || value?.theme === "dark" ? value.theme : "system",
      sendMode: value?.sendMode === "modifier-enter" ? "modifier-enter" : "enter",
      notifications: value?.notifications === true,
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
export function shouldSendOnEnter(
  mode: Preferences["sendMode"],
  event: {
    key: string;
    shiftKey: boolean;
    metaKey: boolean;
    ctrlKey: boolean;
    isComposing: boolean;
  },
) {
  return (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    (mode === "enter" || event.metaKey || event.ctrlKey)
  );
}
