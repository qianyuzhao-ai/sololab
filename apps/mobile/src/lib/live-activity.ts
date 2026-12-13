/**
 * iOS ActivityKit 灵动岛与锁屏实时活动 JS 桥接层。
 *
 * 通过 `requireOptionalNativeModule("SoloLabLiveActivity")` 按需加载本地 Swift 模块：
 * - 在 Expo Go 中自动回退为空操作，绝不崩溃；
 * - 在 `expo run:ios` 原生构建版中支持读取 Push-to-Start Token、监听单会话灵动岛更新 Token，
 *   以及在前台零延迟启动/刷新/结束本地灵动岛。
 */
import type {
  RemoteSessionSnapshot,
  SoloLabLiveActivityAttributes,
  SoloLabLiveActivityContentState,
} from "@sololab/remote-protocol";
import { type EventSubscription, NativeModule, requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export type ActiveLiveActivityToken = {
  sessionId: string;
  activityId: string;
  token: string;
};

type SoloLabLiveActivityEvents = {
  onPushToStartToken: (event: { token: string }) => void;
  onActivityPushToken: (event: ActiveLiveActivityToken) => void;
};

declare class SoloLabLiveActivityNativeModule extends NativeModule<SoloLabLiveActivityEvents> {
  areActivitiesEnabled(): boolean;
  getPushToStartToken(): string | null;
  getActiveActivityTokens(): ActiveLiveActivityToken[];
  startOrUpdateActivity(
    attributes: SoloLabLiveActivityAttributes,
    state: SoloLabLiveActivityContentState,
  ): Promise<string | null>;
  endActivity(sessionId: string, finalState: SoloLabLiveActivityContentState | null): Promise<void>;
}

const HEX_TOKEN_RE = /^[0-9a-fA-F]{32,512}$/;

const liveActivityModule =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<SoloLabLiveActivityNativeModule>("SoloLabLiveActivity")
    : null;

export function isLiveActivityModuleAvailable(): boolean {
  return liveActivityModule !== null;
}

export function areLiveActivitiesEnabled(): boolean {
  if (!liveActivityModule) return false;
  try {
    return Boolean(liveActivityModule.areActivitiesEnabled());
  } catch {
    return false;
  }
}

export function getLiveActivityPushToStartToken(): string | null {
  if (!liveActivityModule) return null;
  try {
    const raw = liveActivityModule.getPushToStartToken()?.trim() ?? "";
    return HEX_TOKEN_RE.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function getActiveLiveActivityTokens(): ActiveLiveActivityToken[] {
  if (!liveActivityModule) return [];
  try {
    const list = liveActivityModule.getActiveActivityTokens() ?? [];
    return list.filter((item) => Boolean(item.sessionId) && HEX_TOKEN_RE.test(item.token));
  } catch {
    return [];
  }
}

export function subscribeLiveActivityPushToStartToken(
  listener: (token: string) => void,
): () => void {
  if (!liveActivityModule) return () => {};
  let sub: EventSubscription | undefined;
  try {
    sub = liveActivityModule.addListener("onPushToStartToken", (event) => {
      const clean = event?.token?.trim() ?? "";
      if (HEX_TOKEN_RE.test(clean)) {
        listener(clean);
      }
    });
  } catch {
    return () => {};
  }
  return () => {
    sub?.remove();
  };
}

export function subscribeSessionLiveActivityToken(
  listener: (event: ActiveLiveActivityToken) => void,
): () => void {
  if (!liveActivityModule) return () => {};
  let sub: EventSubscription | undefined;
  try {
    sub = liveActivityModule.addListener("onActivityPushToken", (event) => {
      const clean = event?.token?.trim() ?? "";
      if (event?.sessionId && HEX_TOKEN_RE.test(clean)) {
        listener({ ...event, token: clean });
      }
    });
  } catch {
    return () => {};
  }
  return () => {
    sub?.remove();
  };
}

export async function startOrUpdateLocalLiveActivity(
  attributes: SoloLabLiveActivityAttributes,
  state: SoloLabLiveActivityContentState,
): Promise<string | null> {
  if (!liveActivityModule) return null;
  try {
    return await liveActivityModule.startOrUpdateActivity(attributes, state);
  } catch {
    return null;
  }
}

export async function endLocalLiveActivity(
  sessionId: string,
  finalState?: SoloLabLiveActivityContentState,
): Promise<void> {
  if (!liveActivityModule) return;
  try {
    await liveActivityModule.endActivity(sessionId, finalState ?? null);
  } catch {
    // 忽略结束不存在或已过期的灵动岛异常。
  }
}

/** 从会话实时快照提取精简灵动岛状态，供本地即时刷新灵动岛面板使用。 */
export function buildLiveActivityStateFromSnapshot(
  snapshot: RemoteSessionSnapshot,
  pendingPermissionTitle?: string,
): SoloLabLiveActivityContentState {
  const totalSteps = snapshot.latestPlan.length;
  const completedSteps = snapshot.latestPlan.filter((entry) => entry.status === "completed").length;

  if (pendingPermissionTitle) {
    return {
      title: snapshot.title || "Coding 任务",
      phase: "approval",
      stepText: `等待审批：${pendingPermissionTitle}`,
      completedSteps,
      totalSteps,
    };
  }

  const lastTurn = snapshot.turns[snapshot.turns.length - 1];
  let latestToolTitle: string | undefined;
  if (lastTurn) {
    for (let i = lastTurn.items.length - 1; i >= 0; i -= 1) {
      const item = lastTurn.items[i];
      if (
        item?.type === "toolCall" &&
        (item.status === "in_progress" || item.status === "pending")
      ) {
        latestToolTitle = item.summary ? `${item.title} · ${item.summary}` : item.title;
        break;
      }
    }
  }

  const activePlanEntry =
    snapshot.latestPlan.find((entry) => entry.status === "in_progress") ??
    snapshot.latestPlan.find((entry) => entry.status === "pending");

  const turnError = lastTurn?.status === "failed" ? lastTurn.error || "执行失败" : undefined;
  const stepText = snapshot.isRunning
    ? latestToolTitle || activePlanEntry?.content || "正在分析与执行…"
    : turnError
      ? `执行异常：${turnError.slice(0, 60)}`
      : "任务已完成";

  return {
    title: snapshot.title || "Coding 任务",
    phase: snapshot.isRunning ? "running" : turnError ? "failed" : "completed",
    stepText: stepText.slice(0, 90),
    completedSteps,
    totalSteps,
  };
}
