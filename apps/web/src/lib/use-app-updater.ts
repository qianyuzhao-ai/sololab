import type { UpdateState } from "@sololab/desktop/api";
import { useSyncExternalStore } from "react";
import { desktop, isDesktop } from "./platform.ts";

let currentState: UpdateState = isDesktop
  ? { phase: "idle", currentVersion: __APP_VERSION__ }
  : { phase: "disabled", currentVersion: __APP_VERSION__, message: "仅 Mac 桌面版支持自动更新" };

let initialized = false;
const listeners = new Set<() => void>();

function setState(next: UpdateState): void {
  currentState = next;
  for (const listener of listeners) {
    listener();
  }
}

function ensureSubscribed(): void {
  if (!isDesktop || initialized) return;
  initialized = true;

  const updater = desktop().updater;
  updater.onEvent((next) => {
    setState(next);
  });
  void updater
    .state()
    .then((initial) => {
      // 若实时推送已经把状态推进到更新的步骤，不回退到旧快照。
      if (currentState.phase === "idle" || currentState.phase === "disabled") {
        setState(initial);
      }
    })
    .catch(() => {});
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  ensureSubscribed();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): UpdateState {
  return currentState;
}

export async function checkForAppUpdates(): Promise<UpdateState> {
  if (!isDesktop) return currentState;
  const next = await desktop().updater.check();
  setState(next);
  return next;
}

export async function quitAndInstallAppUpdate(): Promise<void> {
  if (!isDesktop) return;
  await desktop().updater.quitAndInstall();
}

/** 订阅 Mac App 自动更新状态（模块级单条 IPC 订阅，避免多个页面重复绑定）。 */
export function useAppUpdater() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    state,
    checkForUpdates: checkForAppUpdates,
    quitAndInstall: quitAndInstallAppUpdate,
  };
}
