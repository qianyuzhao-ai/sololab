import { useSyncExternalStore } from "react";

type ProjectSafetyMode = "readOnly" | "automatic";

const defaultSafetyChanged = new EventTarget();
const defaultStorageKey = "sololab.coding.defaultSafety";
const storagePrefix = "sololab.coding.projectSafety:";

export function readDefaultCodingSafetyMode(): ProjectSafetyMode {
  try {
    return localStorage.getItem(defaultStorageKey) === "readOnly" ? "readOnly" : "automatic";
  } catch {
    return "automatic";
  }
}

export function saveDefaultCodingSafetyMode(mode: ProjectSafetyMode) {
  localStorage.setItem(defaultStorageKey, mode);
  defaultSafetyChanged.dispatchEvent(new Event("change"));
}

function subscribeDefaultSafety(listener: () => void) {
  defaultSafetyChanged.addEventListener("change", listener);
  return () => defaultSafetyChanged.removeEventListener("change", listener);
}

export function useDefaultCodingSafetyMode() {
  return useSyncExternalStore(subscribeDefaultSafety, readDefaultCodingSafetyMode);
}

export function readProjectSafetyMode(
  project?: string,
  defaultMode = readDefaultCodingSafetyMode(),
): ProjectSafetyMode {
  if (!project) return "readOnly";
  try {
    const mode = localStorage.getItem(storagePrefix + project);
    if (mode === "readOnly" || mode === "automatic") return mode;
  } catch {
    // 当前会话仍可调整安全模式。
  }
  return defaultMode;
}

export function saveProjectSafetyMode(project: string, mode: ProjectSafetyMode) {
  try {
    localStorage.setItem(storagePrefix + project, mode);
  } catch {
    // 当前会话仍可调整安全模式。
  }
}
