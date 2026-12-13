/**
 * 远程推送与灵动岛实时进度调度器（对标 T3Code 的 AgentActivityPublisher）。
 *
 * 负责监听 AgentCenter 与 RemoteSessionMirror 的状态变化，做三件事：
 * 1. 去重与节流：高频流式输出期间最多每 2.5 秒向活跃灵动岛推送一次状态摘要（priority 5），绝不刷爆 APNs 预算；
 * 2. 锁屏快捷审批：遇到 `permissionRequested` 立刻发送 `time-sensitive` 级别的交互式锁屏通知（携带允许/拒绝 optionId）；
 * 3. 智能静默：如果某台手机当前正打开着对应会话的 WebSocket 实时画面，任务结束时不重复弹通知打扰用户。
 */
import { hostname } from "node:os";
import { basename } from "node:path";
import type { AgentEvent, PendingPermission } from "@sololab/agent-protocol";
import {
  SOLOLAB_LIVE_ACTIVITY_ATTRIBUTES_TYPE,
  SOLOLAB_PERMISSION_CATEGORY,
  type SoloLabLiveActivityAttributes,
  type SoloLabLiveActivityContentState,
  type SoloLabNotificationData,
  summarizeToolInput,
} from "@sololab/remote-protocol";
import type { RemoteApnsEnvironment, RemoteTestPushResult } from "../shared/remote-control.ts";
import type { AgentCenter } from "./agent-center.ts";
import { ApnsPushSender } from "./remote-apns.ts";
import type { RemoteControlStore, StoredPairedDevice } from "./remote-control-store.ts";
import type { RemoteSessionMirror } from "./remote-session-mirror.ts";

const LIVE_ACTIVITY_THROTTLE_MS = 2_500;
const END_DISMISSAL_DELAY_SEC = 120;

type SessionActivityTokenEntry = {
  deviceId: string;
  token: string;
  environment?: RemoteApnsEnvironment;
};

type SessionPublishTrack = {
  lastSentMs: number;
  lastSignature: string;
  pendingTimer?: NodeJS.Timeout;
  pushToStartSentDevices: Set<string>;
};

export class RemoteActivityPublisher {
  readonly #store: RemoteControlStore;
  readonly #mirror: RemoteSessionMirror;
  readonly #sender: ApnsPushSender;
  readonly #hostName: string;
  readonly #isDeviceWatchingSession: (deviceId: string, sessionId: string) => boolean;
  /** sessionId -> Map<deviceId, SessionActivityTokenEntry> */
  readonly #activityTokensBySession = new Map<string, Map<string, SessionActivityTokenEntry>>();
  readonly #tracks = new Map<string, SessionPublishTrack>();
  readonly #alertedPermissionIds = new Set<string>();
  #unsubCenter: (() => void) | undefined;

  constructor(options: {
    store: RemoteControlStore;
    agentCenter: Pick<AgentCenter, "subscribe">;
    mirror: RemoteSessionMirror;
    sender?: ApnsPushSender;
    hostName?: string;
    isDeviceWatchingSession?: (deviceId: string, sessionId: string) => boolean;
  }) {
    this.#store = options.store;
    this.#mirror = options.mirror;
    this.#sender = options.sender ?? new ApnsPushSender();
    this.#hostName = options.hostName ?? hostname();
    this.#isDeviceWatchingSession = options.isDeviceWatchingSession ?? (() => false);
    this.#unsubCenter = options.agentCenter.subscribe((event) => {
      void this.#onAgentEvent(event);
    });
  }

  dispose(): void {
    this.#unsubCenter?.();
    this.#unsubCenter = undefined;
    for (const track of this.#tracks.values()) {
      clearTimeout(track.pendingTimer);
    }
    this.#tracks.clear();
    this.#activityTokensBySession.clear();
    this.#alertedPermissionIds.clear();
    this.#sender.close();
  }

  /** 记录或清除某台手机在指定会话上关联的灵动岛 Push-to-Update 令牌。 */
  registerSessionActivityToken(params: {
    deviceId: string;
    sessionId: string;
    token: string | null;
    environment?: RemoteApnsEnvironment;
  }): void {
    if (!params.token) {
      this.#activityTokensBySession.get(params.sessionId)?.delete(params.deviceId);
      return;
    }
    let byDevice = this.#activityTokensBySession.get(params.sessionId);
    if (!byDevice) {
      byDevice = new Map();
      this.#activityTokensBySession.set(params.sessionId, byDevice);
    }
    byDevice.set(params.deviceId, {
      deviceId: params.deviceId,
      token: params.token,
      ...(params.environment ? { environment: params.environment } : {}),
    });
  }

  /** 向所有已上报 APNs 设备令牌的已配对手机发送一条测试锁屏通知。 */
  async sendTestPush(): Promise<RemoteTestPushResult> {
    const creds = await this.#store.resolveApnsCredentials();
    if (creds.mode === "disabled") {
      throw new Error("请先启用并保存 APNs 推送配置（本机直推或推送中继）");
    }
    const devices = await this.#store.listStoredDevices();
    const targets = devices.filter((d) => Boolean(d.pushRegistration?.apnsDeviceToken));
    if (targets.length === 0) {
      throw new Error(
        "暂无已注册推送令牌的 iOS 设备。请用原生构建版 iOS 客户端连接一次并允许通知权限（Expo Go 不支持获取原生 APNs Token）。",
      );
    }

    let sentCount = 0;
    let failedCount = 0;
    const errors: string[] = [];
    const data: SoloLabNotificationData = { kind: "test" };

    for (const device of targets) {
      const token = device.pushRegistration?.apnsDeviceToken;
      if (!token) continue;
      const res = await this.#sender.send(creds, {
        environment: device.pushRegistration?.apnsEnvironment,
        pushType: "alert",
        deviceToken: token,
        priority: 10,
        payload: {
          aps: {
            alert: {
              title: "SoloLab 推送已就绪",
              body: `来自 ${this.#hostName} 的远程通知通道测试成功。`,
            },
            sound: "default",
          },
          sololab: data,
        },
      });
      if (res.ok) {
        sentCount += 1;
      } else {
        failedCount += 1;
        errors.push(`${device.name}: ${res.reason}`);
        if (res.tokenInvalid) {
          await this.#store.clearInvalidPushToken(device.deviceId, token);
        }
      }
    }

    return { sentCount, failedCount, errors };
  }

  async #onAgentEvent(event: AgentEvent): Promise<void> {
    switch (event.kind) {
      case "promptStarted":
        await this.#handlePromptStarted(event.sessionId, event.text);
        return;

      case "sessionUpdate": {
        const kind = event.notification.update.sessionUpdate;
        if (kind === "plan" || kind === "tool_call" || kind === "tool_call_update") {
          this.#scheduleLiveActivityUpdate(event.notification.sessionId);
        }
        return;
      }

      case "permissionRequested":
        await this.#handlePermissionRequested(event.presetId, event.permission);
        return;

      case "permissionResolved":
        this.#alertedPermissionIds.delete(event.requestId);
        await this.#pushLiveActivityState(event.sessionId, { force: true });
        return;

      case "promptFinished":
        await this.#handlePromptFinished(event);
        return;

      default:
        return;
    }
  }

  async #handlePromptStarted(sessionId: string, promptText: string): Promise<void> {
    const settings = await this.#store.getSettings();
    if (!settings.apns.liveActivitiesEnabled) return;
    const creds = await this.#store.resolveApnsCredentials();
    if (creds.mode === "disabled") return;

    const track = this.#ensureTrack(sessionId);
    const snap = this.#mirror.getSnapshot(sessionId);
    const title = snap?.title || promptText.slice(0, 40) || "Coding 任务";
    const projectName = snap?.cwd ? basename(snap.cwd) || "SoloLab" : "SoloLab";

    const contentState: SoloLabLiveActivityContentState = {
      title,
      phase: "running",
      stepText: "正在分析与执行…",
      completedSteps: 0,
      totalSteps: 0,
    };

    const existingSessionTokens = this.#activityTokensBySession.get(sessionId);
    const devices = await this.#store.listStoredDevices();
    const nowSec = Math.floor(Date.now() / 1_000);

    for (const device of devices) {
      const activeEntry = existingSessionTokens?.get(device.deviceId);
      if (activeEntry) {
        await this.#sendLiveActivityUpdate(creds, sessionId, activeEntry, contentState, 5);
        continue;
      }
      const startToken = device.pushRegistration?.liveActivityPushToStartToken;
      if (!startToken || track.pushToStartSentDevices.has(device.deviceId)) continue;

      track.pushToStartSentDevices.add(device.deviceId);
      const attributes: SoloLabLiveActivityAttributes = {
        sessionId,
        hostName: this.#hostName,
        projectName,
      };
      const res = await this.#sender.send(creds, {
        environment: device.pushRegistration?.apnsEnvironment,
        pushType: "liveactivity",
        deviceToken: startToken,
        priority: 10,
        payload: {
          aps: {
            timestamp: nowSec,
            event: "start",
            "attributes-type": SOLOLAB_LIVE_ACTIVITY_ATTRIBUTES_TYPE,
            attributes,
            "content-state": contentState,
            alert: {
              title: `${projectName} · 开始执行`,
              body: title,
            },
          },
        },
      });
      if (!res.ok && res.tokenInvalid) {
        await this.#store.clearInvalidPushToken(device.deviceId, startToken);
      }
    }
  }

  #scheduleLiveActivityUpdate(sessionId: string): void {
    const track = this.#ensureTrack(sessionId);
    const elapsed = Date.now() - track.lastSentMs;
    if (elapsed >= LIVE_ACTIVITY_THROTTLE_MS) {
      clearTimeout(track.pendingTimer);
      track.pendingTimer = undefined;
      void this.#pushLiveActivityState(sessionId, { force: false });
      return;
    }
    track.pendingTimer ??= setTimeout(() => {
      track.pendingTimer = undefined;
      void this.#pushLiveActivityState(sessionId, { force: false });
    }, LIVE_ACTIVITY_THROTTLE_MS - elapsed);
  }

  async #pushLiveActivityState(
    sessionId: string,
    options: {
      force: boolean;
      overridePhase?: SoloLabLiveActivityContentState["phase"];
      overrideStep?: string;
    },
  ): Promise<void> {
    const settings = await this.#store.getSettings();
    if (!settings.apns.liveActivitiesEnabled) return;
    const byDevice = this.#activityTokensBySession.get(sessionId);
    if (!byDevice || byDevice.size === 0) return;

    const creds = await this.#store.resolveApnsCredentials();
    if (creds.mode === "disabled") return;

    const contentState = this.#buildContentStateFromMirror(
      sessionId,
      options.overridePhase,
      options.overrideStep,
    );
    const signature = JSON.stringify(contentState);
    const track = this.#ensureTrack(sessionId);
    if (!options.force && track.lastSignature === signature) return;

    track.lastSignature = signature;
    track.lastSentMs = Date.now();

    const priority: 5 | 10 = contentState.phase === "approval" ? 10 : 5;
    for (const entry of [...byDevice.values()]) {
      await this.#sendLiveActivityUpdate(creds, sessionId, entry, contentState, priority);
    }
  }

  async #handlePermissionRequested(
    presetId: string | undefined,
    permission: PendingPermission,
  ): Promise<void> {
    if (this.#alertedPermissionIds.has(permission.requestId)) return;
    this.#alertedPermissionIds.add(permission.requestId);

    const rawInput =
      permission.toolCall.rawInput !== undefined
        ? permission.toolCall.rawInput
        : (permission.toolCall as { args?: unknown }).args;
    const detail = summarizeToolInput(rawInput, permission.toolCall.locations);
    const toolTitle = permission.toolCall.title || permission.toolCall.name || "执行工具操作";
    const stepSummary = detail ? `${toolTitle}：${detail}` : toolTitle;

    // 1. 立刻刷新活跃灵动岛为醒目的「等待审批」态
    await this.#pushLiveActivityState(permission.sessionId, {
      force: true,
      overridePhase: "approval",
      overrideStep: `等待审批：${toolTitle}`,
    });

    // 2. 发送锁屏交互式审批通知
    const settings = await this.#store.getSettings();
    if (!settings.apns.notifyOnPermission) return;
    const creds = await this.#store.resolveApnsCredentials();
    if (creds.mode === "disabled") return;

    const snap = this.#mirror.getSnapshot(permission.sessionId);
    const allowOnce = permission.options.find((o) => o.kind === "allow_once");
    const allowAlways = permission.options.find((o) => o.kind === "allow_always");
    const notificationData: SoloLabNotificationData = {
      kind: "permission",
      sessionId: permission.sessionId,
      ...(snap?.cwd ? { cwd: snap.cwd } : {}),
      ...(presetId ? { presetId } : {}),
      requestId: permission.requestId,
      ...(allowOnce ? { allowOnceOptionId: allowOnce.optionId } : {}),
      ...(allowAlways ? { allowAlwaysOptionId: allowAlways.optionId } : {}),
    };

    const devices = await this.#store.listStoredDevices();
    await this.#broadcastAlertToDevices(devices, creds, {
      sessionId: permission.sessionId,
      skipWatchingDevices: false,
      collapseId: `perm-${permission.requestId}`,
      payload: {
        aps: {
          alert: {
            title: "需要你的权限审批",
            subtitle: snap?.title || this.#hostName,
            body: stepSummary,
          },
          sound: "default",
          category: SOLOLAB_PERMISSION_CATEGORY,
          "interruption-level": "time-sensitive",
        },
        sololab: notificationData,
      },
    });
  }

  async #handlePromptFinished(
    event: Extract<AgentEvent, { kind: "promptFinished" }>,
  ): Promise<void> {
    const track = this.#tracks.get(event.sessionId);
    if (track) {
      clearTimeout(track.pendingTimer);
      this.#tracks.delete(event.sessionId);
    }

    const creds = await this.#store.resolveApnsCredentials();
    if (creds.mode === "disabled") return;
    const settings = await this.#store.getSettings();

    // 1. 结束该会话的灵动岛卡片
    const byDevice = this.#activityTokensBySession.get(event.sessionId);
    if (settings.apns.liveActivitiesEnabled && byDevice && byDevice.size > 0) {
      const finalPhase = !event.ok ? "failed" : "completed";
      const finalStep = event.cancelled
        ? "已手动停止"
        : event.ok
          ? "任务执行完成"
          : event.error || "执行出错";
      const finalState = this.#buildContentStateFromMirror(event.sessionId, finalPhase, finalStep);
      const nowSec = Math.floor(Date.now() / 1_000);
      for (const entry of [...byDevice.values()]) {
        await this.#sender.send(creds, {
          environment: entry.environment,
          pushType: "liveactivity",
          deviceToken: entry.token,
          priority: 10,
          payload: {
            aps: {
              timestamp: nowSec,
              event: "end",
              "dismissal-date": nowSec + END_DISMISSAL_DELAY_SEC,
              "content-state": finalState,
            },
          },
        });
      }
      this.#activityTokensBySession.delete(event.sessionId);
    }

    // 2. 用户主动取消的不弹完成通知；其余按开关向后台/锁屏设备推送结果
    if (!settings.apns.notifyOnTurnFinish || event.cancelled || event.stopReason === "cancelled") {
      return;
    }

    const snap = this.#mirror.getSnapshot(event.sessionId);
    const projectName = snap?.cwd ? basename(snap.cwd) : this.#hostName;
    const lastReply = this.#extractLastReplyPreview(event.sessionId);
    const notificationData: SoloLabNotificationData = {
      kind: "turnFinished",
      sessionId: event.sessionId,
      ...(snap?.cwd ? { cwd: snap.cwd } : {}),
      ...(event.presetId ? { presetId: event.presetId } : {}),
      outcome: event.ok ? "completed" : "failed",
    };

    const devices = await this.#store.listStoredDevices();
    await this.#broadcastAlertToDevices(devices, creds, {
      sessionId: event.sessionId,
      skipWatchingDevices: true,
      collapseId: `turn-${event.turnId}`,
      payload: {
        aps: {
          alert: {
            title: event.ok ? `${projectName} · 任务已完成` : `${projectName} · 任务执行失败`,
            ...(snap?.title ? { subtitle: snap.title } : {}),
            body: event.ok
              ? lastReply || "Agent 已完成当前轮次，点击查看详情。"
              : event.error || "执行过程中遇到错误，点击查看详情。",
          },
          sound: "default",
        },
        sololab: notificationData,
      },
    });
  }

  #buildContentStateFromMirror(
    sessionId: string,
    overridePhase?: SoloLabLiveActivityContentState["phase"],
    overrideStep?: string,
  ): SoloLabLiveActivityContentState {
    const snap = this.#mirror.getSnapshot(sessionId);
    const plan = snap?.latestPlan ?? [];
    const totalSteps = plan.length;
    const completedSteps = plan.filter((p) => p.status === "completed").length;
    const activePlanStep = plan.find((p) => p.status === "in_progress")?.content;

    let latestToolTitle: string | undefined;
    const lastTurn = snap?.turns.at(-1);
    if (lastTurn) {
      for (let i = lastTurn.items.length - 1; i >= 0; i -= 1) {
        const item = lastTurn.items[i];
        if (item?.type === "toolCall") {
          latestToolTitle = item.summary ? `${item.title} · ${item.summary}` : item.title;
          break;
        }
      }
    }

    return {
      title: snap?.title || "Coding 任务",
      phase: overridePhase ?? (snap?.isRunning ? "running" : "completed"),
      stepText: (overrideStep || activePlanStep || latestToolTitle || "正在执行…").slice(0, 100),
      completedSteps,
      totalSteps,
    };
  }

  #extractLastReplyPreview(sessionId: string): string {
    const snap = this.#mirror.getSnapshot(sessionId);
    const lastTurn = snap?.turns.at(-1);
    if (!lastTurn) return "";
    for (let i = lastTurn.items.length - 1; i >= 0; i -= 1) {
      const item = lastTurn.items[i];
      if (item?.type === "agentMessage" && item.text.trim()) {
        const singleLine = item.text.replace(/\s+/g, " ").trim();
        return singleLine.length > 120 ? `${singleLine.slice(0, 119)}…` : singleLine;
      }
    }
    return "";
  }

  async #sendLiveActivityUpdate(
    creds: Awaited<ReturnType<RemoteControlStore["resolveApnsCredentials"]>>,
    sessionId: string,
    entry: SessionActivityTokenEntry,
    contentState: SoloLabLiveActivityContentState,
    priority: 5 | 10,
  ): Promise<void> {
    const nowSec = Math.floor(Date.now() / 1_000);
    const res = await this.#sender.send(creds, {
      environment: entry.environment,
      pushType: "liveactivity",
      deviceToken: entry.token,
      priority,
      payload: {
        aps: {
          timestamp: nowSec,
          event: "update",
          "content-state": contentState,
        },
      },
    });
    if (!res.ok && res.tokenInvalid) {
      this.#activityTokensBySession.get(sessionId)?.delete(entry.deviceId);
    }
  }

  async #broadcastAlertToDevices(
    devices: readonly StoredPairedDevice[],
    creds: Awaited<ReturnType<RemoteControlStore["resolveApnsCredentials"]>>,
    options: {
      sessionId: string;
      skipWatchingDevices: boolean;
      collapseId?: string;
      payload: Record<string, unknown>;
    },
  ): Promise<void> {
    for (const device of devices) {
      const token = device.pushRegistration?.apnsDeviceToken;
      if (!token) continue;
      if (
        options.skipWatchingDevices &&
        this.#isDeviceWatchingSession(device.deviceId, options.sessionId)
      ) {
        continue;
      }
      const res = await this.#sender.send(creds, {
        environment: device.pushRegistration?.apnsEnvironment,
        pushType: "alert",
        deviceToken: token,
        priority: 10,
        collapseId: options.collapseId,
        payload: options.payload,
      });
      if (!res.ok && res.tokenInvalid) {
        await this.#store.clearInvalidPushToken(device.deviceId, token);
      }
    }
  }

  #ensureTrack(sessionId: string): SessionPublishTrack {
    let track = this.#tracks.get(sessionId);
    if (!track) {
      track = {
        lastSentMs: 0,
        lastSignature: "",
        pushToStartSentDevices: new Set(),
      };
      this.#tracks.set(sessionId, track);
    }
    return track;
  }
}
