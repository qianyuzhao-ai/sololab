/**
 * 桌面端「远程操控（127.0.0.1 网关 + cloudflared 隧道 + 防自动休眠 + APNs 锁屏推送与灵动岛）」共享类型。
 */
import type { RemoteDevicePushRegistration } from "@sololab/remote-protocol";

export type RemoteTunnelMode = "quick" | "named";

export type RemoteTunnelState = "stopped" | "starting" | "running" | "error";

export type RemoteApnsMode = "disabled" | "direct" | "relay";

export type RemoteApnsEnvironment = "sandbox" | "production";

export type CloudflaredProbeResult = {
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  error?: string;
};

export type PairedRemoteDeviceView = {
  deviceId: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string;
  online: boolean;
  pushRegistered: boolean;
  liveActivityCapable: boolean;
  pushRegistration?: RemoteDevicePushRegistration;
};

export type RemoteApnsSettings = {
  mode: RemoteApnsMode;
  environment: RemoteApnsEnvironment;
  bundleId: string;
  teamId: string;
  keyId: string;
  hasP8Key: boolean;
  relayUrl: string;
  hasRelayToken: boolean;
  notifyOnPermission: boolean;
  notifyOnTurnFinish: boolean;
  liveActivitiesEnabled: boolean;
};

export type RemoteApnsSettingsInput = {
  mode?: RemoteApnsMode;
  environment?: RemoteApnsEnvironment;
  bundleId?: string;
  teamId?: string;
  keyId?: string;
  /** 传非空 PEM 文本更新钥匙串中的 .p8 私钥；传空字符串清除；省略则保持不变。 */
  p8Key?: string;
  relayUrl?: string;
  /** 传非空字符串更新中继鉴权 Token；传空字符串清除；省略则保持不变。 */
  relayToken?: string;
  notifyOnPermission?: boolean;
  notifyOnTurnFinish?: boolean;
  liveActivitiesEnabled?: boolean;
};

export type RemoteControlSettings = {
  enabled: boolean;
  preventSleep: boolean;
  port: number;
  tunnelMode: RemoteTunnelMode;
  namedTunnelHostname: string;
  hasNamedTunnelToken: boolean;
  apns: RemoteApnsSettings;
};

export type RemoteControlSettingsInput = {
  enabled?: boolean;
  preventSleep?: boolean;
  port?: number;
  tunnelMode?: RemoteTunnelMode;
  namedTunnelHostname?: string;
  /** 传非空字符串更新钥匙串中的 Tunnel Token；传空字符串清除；省略则保持原样。 */
  namedTunnelToken?: string;
  apns?: RemoteApnsSettingsInput;
};

export type RemoteTestPushResult = {
  sentCount: number;
  failedCount: number;
  errors: string[];
};

export type RemoteControlSnapshot = {
  settings: RemoteControlSettings;
  gatewayRunning: boolean;
  gatewayPort: number | null;
  gatewayError?: string;
  sleepBlockingActive: boolean;
  cloudflared: CloudflaredProbeResult;
  tunnelState: RemoteTunnelState;
  tunnelPublicUrl: string | null;
  tunnelError?: string;
  tunnelLogs: string[];
  devices: PairedRemoteDeviceView[];
};

export type RemotePairingTicketView = {
  pairingUri: string;
  localPairingUri: string;
  qrSvg: string;
  baseUrl: string;
  expiresAt: string;
};

export type RemoteControlEvent = {
  kind: "changed";
  snapshot: RemoteControlSnapshot;
};
