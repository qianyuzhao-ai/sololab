import type { v2 } from "@sololab/codex-protocol";
import { useSyncExternalStore } from "react";

/**
 * Coding 的四种安全模式（2026-11-08 定）：
 * - 只读：只能看，不能写、不能联网，也不弹审批。
 * - 请求批准：工作区内随便改；越界的请求按 Codex 的规则发给用户审批。
 * - 自动：工作区内随便改；越界的请求先交给 Codex 自带的审核 agent（auto_review），
 *   它批准就直接执行，它拒绝的会显示在界面上，用户可以再批准。
 * - 完全访问：没有沙箱、不弹审批，审批交给谁跟随用户自己的 Codex 配置。只在当前会话生效，不保存。
 *
 * 审批交给谁要每次显式传：用户的 ~/.codex/config.toml 里可能设了 approvals_reviewer，
 * SoloLab 共用这份配置；老会话也可能是在 Codex 桌面端按别的设置开的。
 * 所以 thread/start、thread/resume、turn/start 都从这里取参数。
 */
export type SavedSafetyMode = "readOnly" | "ask" | "automatic";
export type CodingSafetyMode = SavedSafetyMode | "fullAccess";

const SAVED_MODES: readonly string[] = ["readOnly", "ask", "automatic"];
const isSavedMode = (value: unknown): value is SavedSafetyMode =>
  typeof value === "string" && SAVED_MODES.includes(value);

const workspaceWrite: v2.SandboxPolicy = {
  type: "workspaceWrite",
  writableRoots: [],
  networkAccess: false,
  excludeTmpdirEnvVar: true,
  excludeSlashTmp: true,
};

type TurnSafety = Pick<
  v2.TurnStartParams,
  "approvalPolicy" | "approvalsReviewer" | "sandboxPolicy"
>;
type ThreadSafety = Pick<v2.ThreadStartParams, "approvalPolicy" | "approvalsReviewer" | "sandbox">;

const policies: Record<CodingSafetyMode, { turn: TurnSafety; thread: ThreadSafety }> = {
  readOnly: {
    turn: {
      approvalPolicy: "never",
      approvalsReviewer: "user",
      sandboxPolicy: { type: "readOnly", networkAccess: false },
    },
    thread: { approvalPolicy: "never", approvalsReviewer: "user", sandbox: "read-only" },
  },
  ask: {
    turn: {
      approvalPolicy: "on-request",
      approvalsReviewer: "user",
      sandboxPolicy: workspaceWrite,
    },
    thread: { approvalPolicy: "on-request", approvalsReviewer: "user", sandbox: "workspace-write" },
  },
  automatic: {
    turn: {
      approvalPolicy: "on-request",
      approvalsReviewer: "auto_review",
      sandboxPolicy: workspaceWrite,
    },
    thread: {
      approvalPolicy: "on-request",
      approvalsReviewer: "auto_review",
      sandbox: "workspace-write",
    },
  },
  // 完全访问不传 approvalsReviewer，跟随用户的 Codex 配置。
  fullAccess: {
    turn: { approvalPolicy: "never", sandboxPolicy: { type: "dangerFullAccess" } },
    thread: { approvalPolicy: "never", sandbox: "danger-full-access" },
  },
};

/** turn/start 用的安全参数。 */
export function turnSafety(mode: CodingSafetyMode): TurnSafety {
  return policies[mode].turn;
}

/** thread/start、thread/resume 用的安全参数。 */
export function threadSafety(mode: CodingSafetyMode): ThreadSafety {
  return policies[mode].thread;
}

const defaultSafetyChanged = new EventTarget();
const defaultStorageKey = "sololab.coding.defaultSafety";
const storagePrefix = "sololab.coding.projectSafety:";

export function readDefaultCodingSafetyMode(): SavedSafetyMode {
  try {
    const mode = localStorage.getItem(defaultStorageKey);
    return isSavedMode(mode) ? mode : "automatic";
  } catch {
    return "automatic";
  }
}

export function saveDefaultCodingSafetyMode(mode: SavedSafetyMode) {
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
): SavedSafetyMode {
  if (!project) return "readOnly";
  try {
    const mode = localStorage.getItem(storagePrefix + project);
    if (isSavedMode(mode)) return mode;
  } catch {
    // 当前会话仍可调整安全模式。
  }
  return defaultMode;
}

export function saveProjectSafetyMode(project: string, mode: SavedSafetyMode) {
  try {
    localStorage.setItem(storagePrefix + project, mode);
  } catch {
    // 当前会话仍可调整安全模式。
  }
}
