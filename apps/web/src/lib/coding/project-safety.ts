type ProjectSafetyMode = "readOnly" | "automatic";

const storagePrefix = "sololab.coding.projectSafety:";

export function readProjectSafetyMode(project?: string): ProjectSafetyMode {
  if (!project) return "readOnly";
  try {
    if (localStorage.getItem(storagePrefix + project) === "readOnly") return "readOnly";
  } catch {
    // 当前会话仍可调整安全模式。
  }
  return "automatic";
}

export function saveProjectSafetyMode(project: string, mode: ProjectSafetyMode) {
  try {
    localStorage.setItem(storagePrefix + project, mode);
  } catch {
    // 当前会话仍可调整安全模式。
  }
}
