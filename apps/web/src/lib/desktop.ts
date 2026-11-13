/**
 * Coding 工作台用到的本机能力，按当前的壳分别走 Tauri 或 Electron。
 *
 * 迁移期（docs/v1.md 第 2～4 块）两种壳并存。第 4 块做完删 Tauri 时，
 * 把这里的 Tauri 分支删掉就行，调用方不用动。
 * Tauri 的包都用动态 import，免得在 Electron 里一加载就报错。
 */
import type {
  AttachmentKind,
  CodexRuntimeProgress,
  CodexRuntimeStatus,
} from "@sololab/desktop/api";
import { electron, isElectron, isTauri } from "./platform.ts";
import type { Preferences } from "./preferences.ts";

async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

export function codexRuntimeStatus(): Promise<CodexRuntimeStatus> {
  if (isElectron) return electron().codex.runtimeStatus();
  return tauriInvoke("codex_runtime_status");
}

export async function installCodexRuntime(
  onProgress: (progress: CodexRuntimeProgress) => void,
): Promise<void> {
  if (isElectron) return electron().codex.installRuntime(onProgress);
  const { Channel } = await import("@tauri-apps/api/core");
  const progress = new Channel<CodexRuntimeProgress>();
  progress.onmessage = onProgress;
  await tauriInvoke("codex_install_runtime", { progress });
}

export function pickProject(): Promise<string | null> {
  if (isElectron) return electron().codex.pickProject();
  return tauriInvoke("codex_pick_project");
}

export function pickAttachments(): Promise<[path: string, kind: AttachmentKind][]> {
  if (isElectron) return electron().codex.pickAttachments();
  return tauriInvoke("codex_pick_attachments");
}

export function listProjectlessThreads(): Promise<string[]> {
  if (isElectron) return electron().codex.listProjectlessThreads();
  return tauriInvoke("codex_list_projectless_threads");
}

/** 用系统浏览器打开链接。 */
export function openExternal(url: string): Promise<void> {
  if (isElectron) return electron().app.openExternal(url);
  return tauriInvoke("plugin:opener|open_url", { url });
}

/** 让窗口外观（红绿灯、标题栏）跟界面的深浅色一致。浏览器里什么都不做。 */
export async function syncWindowTheme(theme: Preferences["theme"]): Promise<void> {
  if (isElectron) return electron().app.setTheme(theme);
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setTheme(theme === "system" ? null : theme);
}
