/**
 * iOS APNs 原生推送注册、锁屏快捷审批（允许一次 / 始终允许 / 拒绝）与通知深链路由。
 *
 * 设计要点：
 * 1. 自动识别 Expo Go 容器并平滑降级，不影响一期远程操控体验；
 * 2. 锁屏点击「允许一次 / 始终允许 / 拒绝」时设置 `opensAppToForeground: false`，
 *    直接从钥匙串读取已配对凭证在后台向 Mac 网关发审批请求，无需解锁打开 App；
 * 3. 当前台正盯着同一个会话时自动静默「任务完成」横幅，避免重复打扰。
 */
import type { RequestPermissionOutcome } from "@sololab/agent-protocol/types";
import {
  SOLOLAB_ACTION_ALLOW_ALWAYS,
  SOLOLAB_ACTION_ALLOW_ONCE,
  SOLOLAB_ACTION_REJECT,
  SOLOLAB_PERMISSION_CATEGORY,
  type SoloLabNotificationData,
} from "@sololab/remote-protocol";
import { isRunningInExpoGo } from "expo";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import {
  areLiveActivitiesEnabled,
  getLiveActivityPushToStartToken,
  isLiveActivityModuleAvailable,
} from "./live-activity.ts";
import { loadPairedCredentials } from "./storage.ts";

const HEX_TOKEN_RE = /^[0-9a-fA-F]{32,512}$/;

export type MobileApnsEnvironment = "sandbox" | "production";

export type MobilePushCapabilityState = {
  runtimeMode: "expo-go" | "native";
  apnsEnvironment: MobileApnsEnvironment;
  permissionStatus: "undetermined" | "granted" | "denied";
  apnsDeviceToken: string | null;
  liveActivityAvailable: boolean;
  liveActivityEnabled: boolean;
  liveActivityPushToStartToken: string | null;
  statusMessage: string | null;
};

export type NotificationSessionRoute = {
  sessionId: string;
  cwd?: string;
  presetId?: string;
};

export function detectMobileApnsEnvironment(): MobileApnsEnvironment {
  const isDev = Boolean((globalThis as { __DEV__?: boolean }).__DEV__);
  return isDev ? "sandbox" : "production";
}

export function createInitialPushCapabilityState(): MobilePushCapabilityState {
  const inExpoGo = isRunningInExpoGo();
  return {
    runtimeMode: inExpoGo ? "expo-go" : "native",
    apnsEnvironment: detectMobileApnsEnvironment(),
    permissionStatus: "undetermined",
    apnsDeviceToken: null,
    liveActivityAvailable: !inExpoGo && isLiveActivityModuleAvailable(),
    liveActivityEnabled: !inExpoGo && areLiveActivitiesEnabled(),
    liveActivityPushToStartToken: !inExpoGo ? getLiveActivityPushToStartToken() : null,
    statusMessage: inExpoGo
      ? "当前运行在 Expo Go 预览容器中，不支持申请原生 APNs 令牌与灵动岛；使用 expo run:ios --device 安装独立开发版即可解锁。"
      : null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** 从 iOS 原生 APNs `trigger.payload.sololab` 或 `content.data.sololab` 中提取 SoloLab 路由数据。 */
export function extractSoloLabNotificationData(
  notification: Notifications.Notification,
): SoloLabNotificationData | null {
  const candidates: unknown[] = [];

  const trigger: unknown = notification.request.trigger;
  if (isRecord(trigger) && trigger.type === "push" && isRecord(trigger.payload)) {
    candidates.push(trigger.payload.sololab, trigger.payload);
  }
  const contentData = notification.request.content.data;
  if (isRecord(contentData)) {
    candidates.push(contentData.sololab, contentData);
  }

  for (const raw of candidates) {
    if (!isRecord(raw) || typeof raw.kind !== "string") continue;
    if (
      raw.kind === "permission" &&
      typeof raw.sessionId === "string" &&
      typeof raw.requestId === "string"
    ) {
      return {
        kind: "permission",
        sessionId: raw.sessionId,
        requestId: raw.requestId,
        ...(typeof raw.cwd === "string" ? { cwd: raw.cwd } : {}),
        ...(typeof raw.presetId === "string" ? { presetId: raw.presetId } : {}),
        ...(typeof raw.allowOnceOptionId === "string"
          ? { allowOnceOptionId: raw.allowOnceOptionId }
          : {}),
        ...(typeof raw.allowAlwaysOptionId === "string"
          ? { allowAlwaysOptionId: raw.allowAlwaysOptionId }
          : {}),
      };
    }
    if (
      raw.kind === "turnFinished" &&
      typeof raw.sessionId === "string" &&
      (raw.outcome === "completed" || raw.outcome === "failed")
    ) {
      return {
        kind: "turnFinished",
        sessionId: raw.sessionId,
        outcome: raw.outcome,
        ...(typeof raw.cwd === "string" ? { cwd: raw.cwd } : {}),
        ...(typeof raw.presetId === "string" ? { presetId: raw.presetId } : {}),
      };
    }
    if (raw.kind === "test") {
      return { kind: "test" };
    }
  }
  return null;
}

/** 配置前台通知展示策略：如果用户当前正看着该会话，自动静默任务结束通知，避免重复弹窗。 */
export function configureForegroundNotificationHandler(
  isViewingSession: (sessionId: string) => boolean,
): void {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = extractSoloLabNotificationData(notification);
      if (data?.kind === "turnFinished" && isViewingSession(data.sessionId)) {
        return {
          shouldShowBanner: false,
          shouldShowList: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      }
      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      };
    },
  });
}

/** 注册锁屏长按/下拉通知时的三个原生快捷审批按钮。 */
export async function registerPermissionNotificationCategory(): Promise<void> {
  if (Platform.OS !== "ios") return;
  try {
    await Notifications.setNotificationCategoryAsync(
      SOLOLAB_PERMISSION_CATEGORY,
      [
        {
          identifier: SOLOLAB_ACTION_ALLOW_ONCE,
          buttonTitle: "允许一次",
          options: {
            opensAppToForeground: false,
          },
        },
        {
          identifier: SOLOLAB_ACTION_ALLOW_ALWAYS,
          buttonTitle: "始终允许",
          options: {
            opensAppToForeground: false,
          },
        },
        {
          identifier: SOLOLAB_ACTION_REJECT,
          buttonTitle: "拒绝",
          options: {
            isDestructive: true,
            opensAppToForeground: false,
          },
        },
      ],
      {
        showTitle: true,
        showSubtitle: true,
      },
    );
  } catch {
    // Expo Go 或旧系统不支持时静默跳过。
  }
}

/** 请求通知授权并采集原生十六进制 APNs 设备令牌 + 灵动岛 Push-to-Start 令牌。 */
export async function collectMobilePushCapabilities(): Promise<MobilePushCapabilityState> {
  const apnsEnvironment = detectMobileApnsEnvironment();
  if (Platform.OS !== "ios" || isRunningInExpoGo()) {
    return createInitialPushCapabilityState();
  }

  await registerPermissionNotificationCategory();

  const liveActivityAvailable = isLiveActivityModuleAvailable();
  const liveActivityEnabled = areLiveActivitiesEnabled();
  const liveActivityPushToStartToken = getLiveActivityPushToStartToken();

  let permissionStatus: "undetermined" | "granted" | "denied" = "undetermined";
  try {
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;
    if (!granted && existing.canAskAgain) {
      const asked = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
      granted = asked.granted;
    }
    permissionStatus = granted ? "granted" : "denied";
  } catch (error) {
    return {
      runtimeMode: "native",
      apnsEnvironment,
      permissionStatus: "denied",
      apnsDeviceToken: null,
      liveActivityAvailable,
      liveActivityEnabled,
      liveActivityPushToStartToken,
      statusMessage: error instanceof Error ? error.message : String(error),
    };
  }

  if (permissionStatus !== "granted") {
    return {
      runtimeMode: "native",
      apnsEnvironment,
      permissionStatus,
      apnsDeviceToken: null,
      liveActivityAvailable,
      liveActivityEnabled,
      liveActivityPushToStartToken,
      statusMessage: "系统通知权限未开启，请在 iOS「设置 → 通知 → SoloLab」中允许通知。",
    };
  }

  let apnsDeviceToken: string | null = null;
  let statusMessage: string | null = null;
  try {
    const tokenRes = await Notifications.getDevicePushTokenAsync();
    const raw = typeof tokenRes.data === "string" ? tokenRes.data.trim() : "";
    if (HEX_TOKEN_RE.test(raw)) {
      apnsDeviceToken = raw;
    } else if (raw) {
      statusMessage = "获取到的推送令牌不是标准十六进制 APNs Token。";
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    statusMessage = `未能获取 APNs 设备令牌（若使用免费个人开发者签名属正常现象，付费账号开启 Push Notifications Capability 后自动生效）：${detail}`;
  }

  return {
    runtimeMode: "native",
    apnsEnvironment,
    permissionStatus,
    apnsDeviceToken,
    liveActivityAvailable,
    liveActivityEnabled,
    liveActivityPushToStartToken,
    statusMessage,
  };
}

function buildQuickPermissionOutcome(
  actionIdentifier: string,
  data: Extract<SoloLabNotificationData, { kind: "permission" }>,
): RequestPermissionOutcome | null {
  if (actionIdentifier === SOLOLAB_ACTION_ALLOW_ONCE) {
    return {
      outcome: "selected",
      optionId: data.allowOnceOptionId || "allow_once",
    };
  }
  if (actionIdentifier === SOLOLAB_ACTION_ALLOW_ALWAYS) {
    return {
      outcome: "selected",
      optionId: data.allowAlwaysOptionId || data.allowOnceOptionId || "allow_always",
    };
  }
  if (actionIdentifier === SOLOLAB_ACTION_REJECT) {
    return { outcome: "cancelled" };
  }
  return null;
}

/**
 * 直接从钥匙串读取配对凭证并在后台向 Mac 网关提交锁屏快捷审批结果。
 * 这样即便 App 刚被 iOS 后台唤醒、WebSocket 还没连上，也能立刻完成审批放行。
 */
async function postBackgroundPermissionDecision(
  requestId: string,
  outcome: RequestPermissionOutcome,
): Promise<boolean> {
  const creds = await loadPairedCredentials();
  if (!creds) return false;
  const res = await fetch(
    `${creds.baseUrl}/api/v1/permissions/${encodeURIComponent(requestId)}/respond`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${creds.accessToken}`,
        "X-SoloLab-Client": "ios",
      },
      body: JSON.stringify({ outcome }),
    },
  );
  return res.ok;
}

/** 挂载全局通知点击与锁屏快捷审批监听器，返回清理函数。 */
export function attachNotificationResponseListeners(callbacks: {
  onPermissionQuickResolved: (requestId: string) => void;
  onNavigateToSession: (route: NotificationSessionRoute) => void;
}): () => void {
  const handledKeys = new Set<string>();

  const processResponse = async (response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    const dedupeKey = `${response.notification.request.identifier}:${response.actionIdentifier}`;
    if (handledKeys.has(dedupeKey)) return;
    handledKeys.add(dedupeKey);

    const data = extractSoloLabNotificationData(response.notification);
    if (!data || data.kind === "test") return;

    if (data.kind === "permission") {
      const quickOutcome = buildQuickPermissionOutcome(response.actionIdentifier, data);
      if (quickOutcome) {
        try {
          const ok = await postBackgroundPermissionDecision(data.requestId, quickOutcome);
          if (ok) {
            callbacks.onPermissionQuickResolved(data.requestId);
          }
        } catch {
          // 网络抖动时保留通知，用户可点进 App 内审批横幅兜底处理。
          handledKeys.delete(dedupeKey);
          return;
        }
        await Notifications.dismissNotificationAsync(
          response.notification.request.identifier,
        ).catch(() => {});
        return;
      }
    }

    if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
      callbacks.onNavigateToSession({
        sessionId: data.sessionId,
        cwd: data.cwd,
        presetId: data.presetId,
      });
    }
  };

  void Notifications.getLastNotificationResponseAsync()
    .then((initial) => processResponse(initial))
    .catch(() => {});

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    void processResponse(response);
  });

  return () => {
    sub.remove();
  };
}
