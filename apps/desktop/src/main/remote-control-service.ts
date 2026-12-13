/**
 * 远程操控总协调器：统一编排配置存储、127.0.0.1 网关、cloudflared 隧道、防休眠保活与 APNs / 灵动岛推送调度。
 */
import type {
  CloudflaredProbeResult,
  RemoteControlEvent,
  RemoteControlSettingsInput,
  RemoteControlSnapshot,
  RemotePairingTicketView,
  RemoteTestPushResult,
} from "../shared/remote-control.ts";
import type { AgentCenter } from "./agent-center.ts";
import type { AgentProjectsStore } from "./agent-projects.ts";
import { CloudflaredTunnelManager, probeCloudflared } from "./cloudflared-tunnel.ts";
import { RemoteActivityPublisher } from "./remote-activity-publisher.ts";
import type { RemoteControlStore } from "./remote-control-store.ts";
import { RemoteGateway } from "./remote-gateway.ts";
import { RemoteSessionMirror } from "./remote-session-mirror.ts";

export interface SleepBlockerAdapter {
  start(): number;
  stop(id: number): void;
  isStarted(id: number): boolean;
}

export class RemoteControlService {
  readonly #store: RemoteControlStore;
  readonly #mirror: RemoteSessionMirror;
  readonly #gateway: RemoteGateway;
  readonly #tunnel: CloudflaredTunnelManager;
  readonly #publisher: RemoteActivityPublisher;
  readonly #sleepBlocker: SleepBlockerAdapter;
  readonly #listeners = new Set<(event: RemoteControlEvent) => void>();
  #sleepBlockerId: number | null = null;
  #gatewayError: string | undefined;
  #cachedCloudflared: CloudflaredProbeResult | null = null;
  #notifyScheduled = false;

  constructor(options: {
    store: RemoteControlStore;
    agentCenter: AgentCenter;
    projectsStore: Pick<AgentProjectsStore, "list">;
    sleepBlocker: SleepBlockerAdapter;
    hostName?: string;
  }) {
    this.#store = options.store;
    this.#sleepBlocker = options.sleepBlocker;
    this.#mirror = new RemoteSessionMirror(options.agentCenter);
    this.#gateway = new RemoteGateway({
      store: options.store,
      agentCenter: options.agentCenter,
      projectsStore: options.projectsStore,
      mirror: this.#mirror,
      onSessionLiveActivityToken: (params) => this.#publisher.registerSessionActivityToken(params),
      hostName: options.hostName,
      onStateChange: () => this.#scheduleNotify(),
    });
    this.#publisher = new RemoteActivityPublisher({
      store: options.store,
      agentCenter: options.agentCenter,
      mirror: this.#mirror,
      hostName: options.hostName,
      isDeviceWatchingSession: (deviceId, sessionId) =>
        this.#gateway.isDeviceWatchingSession(deviceId, sessionId),
    });
    this.#tunnel = new CloudflaredTunnelManager({
      onChange: () => this.#scheduleNotify(),
    });
  }

  subscribe(listener: (event: RemoteControlEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 应用启动时根据上次保存的开关状态决定是否自动拉起本地网关与隧道。 */
  async startIfEnabled(): Promise<void> {
    const settings = await this.#store.getSettings();
    this.#cachedCloudflared = await probeCloudflared();
    if (settings.enabled) {
      await this.#applyRuntimeState();
    } else {
      this.#syncSleepBlocker(false);
    }
  }

  async snapshot(options?: { refreshProbe?: boolean }): Promise<RemoteControlSnapshot> {
    const settings = await this.#store.getSettings();
    if (!this.#cachedCloudflared || options?.refreshProbe) {
      this.#cachedCloudflared = await probeCloudflared();
    }
    const devices = await this.#store.listDevices(this.#gateway.onlineDeviceIds());
    const sleepBlockingActive =
      this.#sleepBlockerId !== null && this.#sleepBlocker.isStarted(this.#sleepBlockerId);

    return {
      settings,
      gatewayRunning: this.#gateway.running,
      gatewayPort: this.#gateway.port,
      ...(this.#gatewayError ? { gatewayError: this.#gatewayError } : {}),
      sleepBlockingActive,
      cloudflared: this.#cachedCloudflared,
      tunnelState: this.#tunnel.state,
      tunnelPublicUrl: this.#tunnel.publicUrl,
      ...(this.#tunnel.error ? { tunnelError: this.#tunnel.error } : {}),
      tunnelLogs: this.#tunnel.logs(),
      devices,
    };
  }

  async probeCloudflared(): Promise<RemoteControlSnapshot> {
    this.#cachedCloudflared = await probeCloudflared();
    const settings = await this.#store.getSettings();
    if (
      settings.enabled &&
      this.#cachedCloudflared.installed &&
      this.#tunnel.state !== "running" &&
      this.#tunnel.state !== "starting"
    ) {
      await this.#applyRuntimeState();
    }
    const snap = await this.snapshot();
    this.#emitSnapshot(snap);
    return snap;
  }

  async saveSettings(input: RemoteControlSettingsInput): Promise<RemoteControlSnapshot> {
    await this.#store.saveSettings(input);
    await this.#applyRuntimeState();
    const snap = await this.snapshot({ refreshProbe: true });
    this.#emitSnapshot(snap);
    return snap;
  }

  async createPairingTicket(): Promise<RemotePairingTicketView> {
    return this.#gateway.createPairingTicket(this.#tunnel.publicUrl);
  }

  async revokeDevice(deviceId: string): Promise<RemoteControlSnapshot> {
    await this.#store.revokeDevice(deviceId);
    this.#gateway.disconnectDevice(deviceId);
    const snap = await this.snapshot();
    this.#emitSnapshot(snap);
    return snap;
  }

  async sendTestPush(): Promise<RemoteTestPushResult> {
    const res = await this.#publisher.sendTestPush();
    this.#scheduleNotify();
    return res;
  }

  async shutdown(): Promise<void> {
    this.#syncSleepBlocker(false);
    this.#publisher.dispose();
    await Promise.allSettled([this.#tunnel.stop(), this.#gateway.stop()]);
    this.#mirror.dispose();
    this.#listeners.clear();
  }

  async #applyRuntimeState(): Promise<void> {
    const settings = await this.#store.getSettings();

    if (!settings.enabled) {
      this.#syncSleepBlocker(false);
      this.#gatewayError = undefined;
      await Promise.allSettled([this.#tunnel.stop(), this.#gateway.stop()]);
      return;
    }

    this.#syncSleepBlocker(settings.preventSleep);

    let boundPort: number;
    try {
      boundPort = await this.#gateway.start(settings.port);
      this.#gatewayError = undefined;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.#gatewayError = `本地端口 127.0.0.1:${settings.port} 启动失败：${msg}`;
      await this.#tunnel.stop();
      return;
    }

    if (settings.tunnelMode === "quick") {
      await this.#tunnel.start({ mode: "quick", localPort: boundPort });
      return;
    }

    const token = await this.#store.getNamedTunnelToken();
    if (!token || !settings.namedTunnelHostname) {
      await this.#tunnel.stop();
      return;
    }
    await this.#tunnel.start({
      mode: "named",
      hostname: settings.namedTunnelHostname,
      tunnelToken: token,
    });
  }

  #syncSleepBlocker(shouldBlock: boolean): void {
    const currentlyActive =
      this.#sleepBlockerId !== null && this.#sleepBlocker.isStarted(this.#sleepBlockerId);
    if (shouldBlock && !currentlyActive) {
      this.#sleepBlockerId = this.#sleepBlocker.start();
    } else if (!shouldBlock && this.#sleepBlockerId !== null) {
      if (currentlyActive) {
        this.#sleepBlocker.stop(this.#sleepBlockerId);
      }
      this.#sleepBlockerId = null;
    }
  }

  #scheduleNotify(): void {
    if (this.#notifyScheduled || this.#listeners.size === 0) return;
    this.#notifyScheduled = true;
    queueMicrotask(() => {
      this.#notifyScheduled = false;
      if (this.#listeners.size === 0) return;
      void this.snapshot()
        .then((snap) => this.#emitSnapshot(snap))
        .catch(() => {});
    });
  }

  #emitSnapshot(snapshot: RemoteControlSnapshot): void {
    const event: RemoteControlEvent = { kind: "changed", snapshot };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
