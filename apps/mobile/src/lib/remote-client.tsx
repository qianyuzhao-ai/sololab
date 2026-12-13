/**
 * iOS 移动端远程通信核心：统一管理配对鉴权、HTTPS REST 调用、WSS 实时事件流与断线自动重连。
 *
 * 关键体验细节：
 * - App 从后台切回前台（AppState -> active）时立即触发重连并按 `afterSeq` 补齐漏掉的消息块；
 * - 收到 Mac 端移除设备（HTTP 401 或 WS 4401）时立即清空本地钥匙串并切回未配对态；
 * - 收到新的工具权限审批请求时触发 iOS 原生触觉震动提醒。
 */
import type { PendingPermission, RequestPermissionOutcome } from "@sololab/agent-protocol/types";
import {
  applyRemoteSessionEvent,
  normalizeRemoteBaseUrl,
  parsePairingInput,
  type RemoteAgentInstanceSummary,
  type RemoteBootstrapResponse,
  type RemoteClientFrame,
  type RemoteCreateSessionResponse,
  type RemoteOpenSessionResponse,
  type RemotePairClaimResponse,
  type RemoteProjectSummary,
  type RemotePromptResponse,
  type RemoteServerFrame,
  type RemoteSessionSnapshot,
  type RemoteSessionSummary,
  type RemoteSetConfigResponse,
} from "@sololab/remote-protocol";
import * as Haptics from "expo-haptics";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { AppState, Platform } from "react-native";
import {
  buildLiveActivityStateFromSnapshot,
  endLocalLiveActivity,
  getActiveLiveActivityTokens,
  startOrUpdateLocalLiveActivity,
  subscribeLiveActivityPushToStartToken,
  subscribeSessionLiveActivityToken,
} from "./live-activity.ts";
import {
  collectMobilePushCapabilities,
  configureForegroundNotificationHandler,
  createInitialPushCapabilityState,
  type MobilePushCapabilityState,
} from "./push-notifications.ts";
import {
  clearPairedCredentials,
  loadPairedCredentials,
  type PairedHostCredentials,
  savePairedCredentials,
} from "./storage.ts";

const WS_CLOSE_REVOKED = 4401;
const CLIENT_PING_MS = 20_000;

export type ConnectionPhase = "loading" | "unpaired" | "connecting" | "online" | "reconnecting";

export type RemoteStoreState = {
  phase: ConnectionPhase;
  credentials: PairedHostCredentials | null;
  lastError: string | null;
  lastPingMs: number | null;
  hostName: string;
  scratchCwd: string;
  activePresetId: string;
  agents: RemoteAgentInstanceSummary[];
  projects: RemoteProjectSummary[];
  sessions: RemoteSessionSummary[];
  pendingPermissions: PendingPermission[];
  sessionSnapshots: Record<string, RemoteSessionSnapshot>;
  pushCapability: MobilePushCapabilityState;
};

type ReactNativeWebSocketCtor = {
  new (
    url: string,
    protocols?: string | string[],
    options?: { headers?: Record<string, string> },
  ): WebSocket;
};

function toWebSocketUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  const wsBase = clean.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
  return `${wsBase}/api/v1/ws`;
}

function createInitialState(): RemoteStoreState {
  return {
    phase: "loading",
    credentials: null,
    lastError: null,
    lastPingMs: null,
    hostName: "Mac",
    scratchCwd: "",
    activePresetId: "agy",
    agents: [],
    projects: [],
    sessions: [],
    pendingPermissions: [],
    sessionSnapshots: {},
    pushCapability: createInitialPushCapabilityState(),
  };
}

class RemoteConnectionController {
  #state: RemoteStoreState = createInitialState();
  readonly #listeners = new Set<() => void>();
  #ws: WebSocket | null = null;
  #reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  #pingTimer: ReturnType<typeof setInterval> | undefined;
  #reconnectAttempts = 0;
  #refreshDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #activeSessionSubscriptions = new Map<string, number>();
  readonly #locallyActiveLiveActivities = new Set<string>();
  #lastUploadedDevicePushSignature = "";
  readonly #uploadedSessionActivityTokens = new Map<string, string>();
  #bootstrappedOnce = false;

  getSnapshot = (): RemoteStoreState => this.#state;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  async init(): Promise<void> {
    if (this.#bootstrappedOnce) return;
    this.#bootstrappedOnce = true;

    configureForegroundNotificationHandler((sessionId) => this.isViewingSession(sessionId));

    subscribeLiveActivityPushToStartToken((token) => {
      this.#setState({
        ...this.#state,
        pushCapability: {
          ...this.#state.pushCapability,
          liveActivityPushToStartToken: token,
        },
      });
      void this.#syncDevicePushTokensIfNeeded();
    });

    subscribeSessionLiveActivityToken(({ sessionId, token }) => {
      void this.registerSessionLiveActivityToken(sessionId, token);
    });

    void this.refreshPushCapabilities();

    const saved = await loadPairedCredentials();
    if (!saved) {
      this.#setState({ ...this.#state, phase: "unpaired", credentials: null });
      return;
    }
    this.#setState({
      ...this.#state,
      phase: "connecting",
      credentials: saved,
      hostName: saved.hostName,
    });
    await this.refreshBootstrap();
    this.#connectWebSocket();
  }

  onAppForeground(): void {
    void this.refreshPushCapabilities();
    if (!this.#state.credentials) return;
    void this.refreshBootstrap();
    if (!this.#ws || this.#ws.readyState !== WebSocket.OPEN) {
      this.#reconnectAttempts = 0;
      this.#connectWebSocket();
    } else {
      void this.#syncDevicePushTokensIfNeeded();
      this.#syncExistingLiveActivityTokens();
    }
  }

  isViewingSession(sessionId: string): boolean {
    return (this.#activeSessionSubscriptions.get(sessionId) ?? 0) > 0;
  }

  markPermissionQuickResolved(requestId: string): void {
    const target = this.#state.pendingPermissions.find((p) => p.requestId === requestId);
    this.#setState({
      ...this.#state,
      pendingPermissions: this.#state.pendingPermissions.filter((p) => p.requestId !== requestId),
    });
    if (target) {
      void this.#syncLocalLiveActivityForSession(target.sessionId);
    }
  }

  async refreshPushCapabilities(): Promise<void> {
    const nextCap = await collectMobilePushCapabilities();
    this.#setState({
      ...this.#state,
      pushCapability: nextCap,
    });
    void this.#syncDevicePushTokensIfNeeded();
    this.#syncExistingLiveActivityTokens();
  }

  async registerSessionLiveActivityToken(sessionId: string, token: string | null): Promise<void> {
    if (!this.#state.credentials) return;
    const prev = this.#uploadedSessionActivityTokens.get(sessionId);
    const cacheVal = token ?? "__null__";
    if (prev === cacheVal) return;
    try {
      await this.#authedFetch(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/live-activity-token`,
        {
          method: "PUT",
          body: JSON.stringify({
            activityPushToken: token,
            apnsEnvironment: this.#state.pushCapability.apnsEnvironment,
          }),
        },
      );
      this.#uploadedSessionActivityTokens.set(sessionId, cacheVal);
    } catch {
      // 网络暂不可达时等下次重连再同步。
    }
  }

  /** 用扫码或剪贴板里的配对链接向 Mac 换取永久访问令牌。 */
  async pairWithInput(rawInput: string, deviceName?: string): Promise<void> {
    const parsed = parsePairingInput(rawInput);
    const expMs = Date.parse(parsed.expiresAt);
    if (Number.isFinite(expMs) && Date.now() > expMs) {
      throw new Error("该配对码已超过 120 秒有效期，请在 Mac 设置页重新生成");
    }

    const fallbackName = Platform.OS === "ios" ? "iPhone" : "SoloLab Mobile";
    let claimRes: Response;
    try {
      claimRes = await fetch(`${parsed.baseUrl}/api/v1/pair/claim`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-SoloLab-Client": "ios",
        },
        body: JSON.stringify({
          secret: parsed.secret,
          deviceName: deviceName?.trim() || fallbackName,
        }),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(parsed.baseUrl)) {
        throw new Error(
          "当前配对码指向本机回环地址 (127.0.0.1)，仅支持 Mac 本机模拟器，iPhone 真机无法访问。请确认 Mac 端已安装 cloudflared 且隧道状态显示「运行中 (https://...)」后重新生成配对二维码。",
        );
      }
      throw new Error(`无法连接到隧道地址（${parsed.baseUrl}）：${detail}`);
    }

    const data = (await claimRes.json().catch(() => ({}))) as Partial<RemotePairClaimResponse> & {
      error?: string;
    };
    if (!claimRes.ok || !data.accessToken || !data.deviceId) {
      throw new Error(data.error || `配对失败（HTTP ${claimRes.status}）`);
    }

    const credentials: PairedHostCredentials = {
      baseUrl: parsed.baseUrl,
      accessToken: data.accessToken,
      deviceId: data.deviceId,
      hostName: data.hostName || "Mac",
      pairedAt: new Date().toISOString(),
    };

    await savePairedCredentials(credentials);
    this.#closeWebSocket();
    this.#reconnectAttempts = 0;
    this.#lastUploadedDevicePushSignature = "";
    this.#uploadedSessionActivityTokens.clear();
    this.#setState({
      ...createInitialState(),
      pushCapability: this.#state.pushCapability,
      phase: "connecting",
      credentials,
      hostName: credentials.hostName,
    });

    await this.refreshBootstrap();
    this.#connectWebSocket();
  }

  /** 临时隧道重启换了域名、但设备令牌仍在时，可直接更新连接域名。 */
  async updateBaseUrl(rawUrl: string): Promise<void> {
    const creds = this.#state.credentials;
    if (!creds) throw new Error("当前尚未配对设备");
    const baseUrl = normalizeRemoteBaseUrl(
      /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl : `https://${rawUrl.trim()}`,
    );
    const started = Date.now();
    const pingRes = await fetch(`${baseUrl}/api/v1/ping`, {
      headers: { "X-SoloLab-Client": "ios" },
    });
    if (!pingRes.ok) {
      throw new Error(`无法连通该地址（HTTP ${pingRes.status}）`);
    }
    const latency = Date.now() - started;
    const updated: PairedHostCredentials = { ...creds, baseUrl };
    await savePairedCredentials(updated);
    this.#closeWebSocket();
    this.#reconnectAttempts = 0;
    this.#setState({
      ...this.#state,
      credentials: updated,
      lastPingMs: latency,
      lastError: null,
      phase: "connecting",
    });
    await this.refreshBootstrap();
    this.#connectWebSocket();
  }

  async measurePing(): Promise<number> {
    const creds = this.#state.credentials;
    if (!creds) throw new Error("尚未连接 Mac");
    const started = Date.now();
    const res = await fetch(`${creds.baseUrl}/api/v1/ping`, {
      headers: { "X-SoloLab-Client": "ios" },
    });
    if (!res.ok) throw new Error(`测速失败（HTTP ${res.status}）`);
    const ms = Date.now() - started;
    this.#setState({ ...this.#state, lastPingMs: ms, lastError: null });
    return ms;
  }

  async unpair(): Promise<void> {
    this.#closeWebSocket();
    this.#activeSessionSubscriptions.clear();
    this.#lastUploadedDevicePushSignature = "";
    this.#uploadedSessionActivityTokens.clear();
    for (const sessionId of this.#locallyActiveLiveActivities) {
      void endLocalLiveActivity(sessionId);
    }
    this.#locallyActiveLiveActivities.clear();
    await clearPairedCredentials();
    this.#setState({
      ...createInitialState(),
      pushCapability: this.#state.pushCapability,
      phase: "unpaired",
    });
  }

  async refreshBootstrap(): Promise<void> {
    if (!this.#state.credentials) return;
    try {
      const boot = await this.#authedFetch<RemoteBootstrapResponse>("/api/v1/bootstrap", {
        method: "GET",
      });
      if (!boot) return;
      this.#setState({
        ...this.#state,
        hostName: boot.hostName || this.#state.hostName,
        scratchCwd: boot.scratchCwd,
        activePresetId: boot.activePresetId,
        agents: boot.agents,
        projects: boot.projects,
        sessions: boot.sessions,
        pendingPermissions: boot.pendingPermissions,
        lastError: null,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.#setState({ ...this.#state, lastError: msg });
    }
  }

  async createSession(params: {
    cwd?: string;
    presetId?: string;
  }): Promise<RemoteCreateSessionResponse> {
    const created = await this.#authedFetch<RemoteCreateSessionResponse>("/api/v1/sessions", {
      method: "POST",
      body: JSON.stringify(params),
    });
    if (!created) throw new Error("新建会话失败");
    this.#setState({
      ...this.#state,
      sessionSnapshots: {
        ...this.#state.sessionSnapshots,
        [created.sessionId]: created.snapshot,
      },
    });
    void this.refreshBootstrap();
    return created;
  }

  async openSession(params: {
    sessionId: string;
    cwd: string;
    presetId?: string;
  }): Promise<RemoteSessionSnapshot> {
    const opened = await this.#authedFetch<RemoteOpenSessionResponse>(
      `/api/v1/sessions/${encodeURIComponent(params.sessionId)}/open`,
      {
        method: "POST",
        body: JSON.stringify({ cwd: params.cwd, presetId: params.presetId }),
      },
    );
    if (!opened) throw new Error("打开会话失败");

    const mergedPermissions = [
      ...this.#state.pendingPermissions.filter((p) => p.sessionId !== params.sessionId),
      ...opened.pendingPermissions,
    ];
    this.#setState({
      ...this.#state,
      pendingPermissions: mergedPermissions,
      sessionSnapshots: {
        ...this.#state.sessionSnapshots,
        [params.sessionId]: opened.snapshot,
      },
    });
    this.#sendClientFrame({
      type: "subscribe.session",
      sessionId: params.sessionId,
      afterSeq: opened.snapshot.seq,
    });
    void this.#syncLocalLiveActivityForSession(params.sessionId);
    return opened.snapshot;
  }

  retainSessionSubscription(sessionId: string): () => void {
    const prev = this.#activeSessionSubscriptions.get(sessionId) ?? 0;
    this.#activeSessionSubscriptions.set(sessionId, prev + 1);
    if (prev === 0) {
      const knownSeq = this.#state.sessionSnapshots[sessionId]?.seq;
      this.#sendClientFrame({
        type: "subscribe.session",
        sessionId,
        ...(knownSeq !== undefined ? { afterSeq: knownSeq } : {}),
      });
    }
    return () => {
      const cur = this.#activeSessionSubscriptions.get(sessionId) ?? 0;
      if (cur <= 1) {
        this.#activeSessionSubscriptions.delete(sessionId);
        this.#sendClientFrame({ type: "unsubscribe.session", sessionId });
      } else {
        this.#activeSessionSubscriptions.set(sessionId, cur - 1);
      }
    };
  }

  async sendPrompt(params: {
    sessionId: string;
    text: string;
    presetId?: string;
  }): Promise<RemotePromptResponse> {
    const turnId = `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const existing = this.#state.sessionSnapshots[params.sessionId];
    if (existing) {
      // 本地先乐观插入提问气泡，零延迟反馈；主进程广播回同 turnId 时会自动去重。
      const optimistic = applyRemoteSessionEvent(existing, {
        kind: "promptStarted",
        turnId,
        text: params.text,
      });
      this.#setState({
        ...this.#state,
        sessionSnapshots: {
          ...this.#state.sessionSnapshots,
          [params.sessionId]: { ...optimistic, seq: existing.seq },
        },
      });
      void this.#syncLocalLiveActivityForSession(params.sessionId);
    }

    const res = await this.#authedFetch<RemotePromptResponse>(
      `/api/v1/sessions/${encodeURIComponent(params.sessionId)}/prompt`,
      {
        method: "POST",
        body: JSON.stringify({
          text: params.text,
          presetId: params.presetId,
          turnId,
        }),
      },
    );
    if (!res) throw new Error("发送消息失败");
    return res;
  }

  async cancelSession(params: { sessionId: string; presetId?: string }): Promise<void> {
    await this.#authedFetch(`/api/v1/sessions/${encodeURIComponent(params.sessionId)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ presetId: params.presetId }),
    });
  }

  async setConfigOption(params: {
    sessionId: string;
    configId: string;
    value: string | boolean;
    presetId?: string;
  }): Promise<void> {
    const res = await this.#authedFetch<RemoteSetConfigResponse>(
      `/api/v1/sessions/${encodeURIComponent(params.sessionId)}/config`,
      {
        method: "POST",
        body: JSON.stringify({
          configId: params.configId,
          value: params.value,
          presetId: params.presetId,
        }),
      },
    );
    const snap = this.#state.sessionSnapshots[params.sessionId];
    if (res && snap) {
      this.#setState({
        ...this.#state,
        sessionSnapshots: {
          ...this.#state.sessionSnapshots,
          [params.sessionId]: {
            ...snap,
            configOptions: res.configOptions,
          },
        },
      });
    }
  }

  async setMode(params: { sessionId: string; modeId: string; presetId?: string }): Promise<void> {
    await this.#authedFetch(`/api/v1/sessions/${encodeURIComponent(params.sessionId)}/mode`, {
      method: "POST",
      body: JSON.stringify({
        modeId: params.modeId,
        presetId: params.presetId,
      }),
    });
    const snap = this.#state.sessionSnapshots[params.sessionId];
    if (snap?.modes) {
      this.#setState({
        ...this.#state,
        sessionSnapshots: {
          ...this.#state.sessionSnapshots,
          [params.sessionId]: {
            ...snap,
            modes: { ...snap.modes, currentModeId: params.modeId },
          },
        },
      });
    }
  }

  async respondPermission(requestId: string, outcome: RequestPermissionOutcome): Promise<void> {
    const target = this.#state.pendingPermissions.find((p) => p.requestId === requestId);
    await this.#authedFetch(`/api/v1/permissions/${encodeURIComponent(requestId)}/respond`, {
      method: "POST",
      body: JSON.stringify({ outcome }),
    });
    this.#setState({
      ...this.#state,
      pendingPermissions: this.#state.pendingPermissions.filter((p) => p.requestId !== requestId),
    });
    if (target) {
      void this.#syncLocalLiveActivityForSession(target.sessionId);
    }
  }

  async #authedFetch<T = unknown>(path: string, init: RequestInit): Promise<T | undefined> {
    const creds = this.#state.credentials;
    if (!creds) throw new Error("尚未配对 Mac 设备");

    const res = await fetch(`${creds.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${creds.accessToken}`,
        "X-SoloLab-Client": "ios",
        ...(init.headers ?? {}),
      },
    });

    if (res.status === 401) {
      await this.unpair();
      throw new Error("设备授权已失效或在 Mac 端被移除，请重新配对");
    }

    const payload = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new Error(payload.error || `请求失败（HTTP ${res.status}）`);
    }
    return payload;
  }

  #connectWebSocket(): void {
    const creds = this.#state.credentials;
    if (!creds) return;

    this.#closeWebSocket();
    const wsUrl = toWebSocketUrl(creds.baseUrl);
    const WsCtor = WebSocket as unknown as ReactNativeWebSocketCtor;
    const ws = new WsCtor(wsUrl, undefined, {
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        "X-SoloLab-Client": "ios",
      },
    });
    this.#ws = ws;

    ws.onopen = () => {
      if (this.#ws !== ws) return;
      this.#reconnectAttempts = 0;
      this.#setState({ ...this.#state, phase: "online", lastError: null });

      // 重连成功后自动续订当前正打开着的会话流，并传 afterSeq 补齐断线期间漏掉的片段。
      for (const sessionId of this.#activeSessionSubscriptions.keys()) {
        const knownSeq = this.#state.sessionSnapshots[sessionId]?.seq;
        this.#sendClientFrame({
          type: "subscribe.session",
          sessionId,
          ...(knownSeq !== undefined ? { afterSeq: knownSeq } : {}),
        });
      }

      clearInterval(this.#pingTimer);
      this.#pingTimer = setInterval(() => {
        this.#sendClientFrame({ type: "ping", ts: Date.now() });
      }, CLIENT_PING_MS);
    };

    ws.onmessage = (event) => {
      if (this.#ws !== ws || typeof event.data !== "string") return;
      try {
        const frame = JSON.parse(event.data) as RemoteServerFrame;
        this.#handleServerFrame(frame);
      } catch {
        // 忽略非法帧。
      }
    };

    ws.onerror = () => {
      // 具体重连统一在 onclose 中处理。
    };

    ws.onclose = (event) => {
      if (this.#ws !== ws) return;
      this.#ws = null;
      clearInterval(this.#pingTimer);
      this.#pingTimer = undefined;

      if (event.code === WS_CLOSE_REVOKED) {
        void this.unpair();
        return;
      }

      if (!this.#state.credentials) return;
      this.#scheduleReconnect();
    };
  }

  #scheduleReconnect(): void {
    clearTimeout(this.#reconnectTimer);
    const delayMs = Math.min(15_000, 1_000 * 2 ** this.#reconnectAttempts);
    this.#reconnectAttempts += 1;
    this.#setState({
      ...this.#state,
      phase: "reconnecting",
    });
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = undefined;
      if (!this.#state.credentials) return;
      this.#connectWebSocket();
    }, delayMs);
  }

  #closeWebSocket(): void {
    clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = undefined;
    clearInterval(this.#pingTimer);
    this.#pingTimer = undefined;
    clearTimeout(this.#refreshDebounceTimer);
    this.#refreshDebounceTimer = undefined;

    const prev = this.#ws;
    this.#ws = null;
    if (prev) {
      prev.onopen = null;
      prev.onmessage = null;
      prev.onerror = null;
      prev.onclose = null;
      try {
        prev.close();
      } catch {
        // 忽略关闭异常。
      }
    }
  }

  #sendClientFrame(frame: RemoteClientFrame): void {
    if (!this.#ws || this.#ws.readyState !== WebSocket.OPEN) return;
    try {
      this.#ws.send(JSON.stringify(frame));
    } catch {
      // 忽略单帧发送失败。
    }
  }

  #handleServerFrame(frame: RemoteServerFrame): void {
    switch (frame.type) {
      case "hello":
        this.#setState({
          ...this.#state,
          phase: "online",
          hostName: frame.hostName || this.#state.hostName,
          agents: frame.agents,
          pendingPermissions: frame.pendingPermissions,
        });
        void this.#syncDevicePushTokensIfNeeded();
        this.#syncExistingLiveActivityTokens();
        return;

      case "pong":
        this.#setState({
          ...this.#state,
          lastPingMs: Math.max(0, Date.now() - frame.ts),
        });
        return;

      case "session.snapshot":
        this.#setState({
          ...this.#state,
          sessionSnapshots: {
            ...this.#state.sessionSnapshots,
            [frame.sessionId]: frame.snapshot,
          },
        });
        void this.#syncLocalLiveActivityForSession(frame.sessionId);
        return;

      case "session.events": {
        const current = this.#state.sessionSnapshots[frame.sessionId];
        if (!current) return;
        let updated = current;
        for (const item of frame.events) {
          updated = applyRemoteSessionEvent(updated, item.event);
          updated = { ...updated, seq: item.seq };
        }
        this.#setState({
          ...this.#state,
          sessionSnapshots: {
            ...this.#state.sessionSnapshots,
            [frame.sessionId]: updated,
          },
        });
        void this.#syncLocalLiveActivityForSession(frame.sessionId);
        return;
      }

      case "permission.requested": {
        const exists = this.#state.pendingPermissions.some(
          (item) => item.requestId === frame.permission.requestId,
        );
        const nextList = exists
          ? this.#state.pendingPermissions
          : [...this.#state.pendingPermissions, frame.permission];
        this.#setState({
          ...this.#state,
          pendingPermissions: nextList,
        });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        void this.#syncLocalLiveActivityForSession(frame.permission.sessionId);
        return;
      }

      case "permission.resolved":
        this.#setState({
          ...this.#state,
          pendingPermissions: this.#state.pendingPermissions.filter(
            (item) => item.requestId !== frame.requestId,
          ),
        });
        void this.#syncLocalLiveActivityForSession(frame.sessionId);
        return;

      case "agents.changed":
        this.#setState({
          ...this.#state,
          agents: frame.agents,
        });
        return;

      case "sessions.changed":
        clearTimeout(this.#refreshDebounceTimer);
        this.#refreshDebounceTimer = setTimeout(() => {
          void this.refreshBootstrap();
        }, 250);
        return;
    }
  }

  async #syncDevicePushTokensIfNeeded(): Promise<void> {
    const creds = this.#state.credentials;
    if (!creds) return;
    const cap = this.#state.pushCapability;
    if (!cap.apnsDeviceToken && !cap.liveActivityPushToStartToken) return;

    const signature = [
      creds.baseUrl,
      creds.deviceId,
      cap.apnsEnvironment,
      cap.apnsDeviceToken ?? "",
      cap.liveActivityPushToStartToken ?? "",
    ].join("|");
    if (signature === this.#lastUploadedDevicePushSignature) return;

    try {
      await this.#authedFetch("/api/v1/devices/current/push-token", {
        method: "PUT",
        body: JSON.stringify({
          apnsEnvironment: cap.apnsEnvironment,
          ...(cap.apnsDeviceToken ? { apnsDeviceToken: cap.apnsDeviceToken } : {}),
          ...(cap.liveActivityPushToStartToken
            ? { liveActivityPushToStartToken: cap.liveActivityPushToStartToken }
            : {}),
        }),
      });
      this.#lastUploadedDevicePushSignature = signature;
    } catch {
      // 待下次恢复在线时自动补报。
    }
  }

  #syncExistingLiveActivityTokens(): void {
    if (!this.#state.credentials) return;
    const activeTokens = getActiveLiveActivityTokens();
    for (const entry of activeTokens) {
      this.#locallyActiveLiveActivities.add(entry.sessionId);
      void this.registerSessionLiveActivityToken(entry.sessionId, entry.token);
    }
  }

  async #syncLocalLiveActivityForSession(sessionId: string): Promise<void> {
    if (!this.#state.pushCapability.liveActivityEnabled) return;
    const snapshot = this.#state.sessionSnapshots[sessionId];
    if (!snapshot) return;

    const pendingPerm = this.#state.pendingPermissions.find((p) => p.sessionId === sessionId);
    const pendingTitle = pendingPerm
      ? pendingPerm.toolCall.title || pendingPerm.toolCall.name || "执行工具操作"
      : undefined;
    const contentState = buildLiveActivityStateFromSnapshot(snapshot, pendingTitle);

    if (snapshot.isRunning || pendingPerm) {
      const cwdParts = (snapshot.cwd ?? "").split("/").filter(Boolean);
      const projectName = cwdParts[cwdParts.length - 1] || "SoloLab";
      this.#locallyActiveLiveActivities.add(sessionId);
      await startOrUpdateLocalLiveActivity(
        {
          sessionId,
          hostName: this.#state.hostName || "Mac",
          projectName,
        },
        contentState,
      );
      return;
    }

    if (this.#locallyActiveLiveActivities.has(sessionId)) {
      this.#locallyActiveLiveActivities.delete(sessionId);
      await endLocalLiveActivity(sessionId, contentState);
      void this.registerSessionLiveActivityToken(sessionId, null);
    }
  }

  #setState(next: RemoteStoreState): void {
    this.#state = next;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

const singletonController = new RemoteConnectionController();
const RemoteContext = createContext<RemoteConnectionController>(singletonController);

export function RemoteProvider({ children }: { children: ReactNode }) {
  const controllerRef = useRef(singletonController);

  useEffect(() => {
    void controllerRef.current.init();
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        controllerRef.current.onAppForeground();
      }
    });
    return () => sub.remove();
  }, []);

  return <RemoteContext.Provider value={controllerRef.current}>{children}</RemoteContext.Provider>;
}

export function useRemote() {
  const controller = useContext(RemoteContext);
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  return { state, controller };
}
