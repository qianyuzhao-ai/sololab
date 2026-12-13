/**
 * 桌面端「远程操控（127.0.0.1 网关 + cloudflared 隧道 + 防自动休眠）」在主进程、预加载与界面之间共享的类型。
 */
import type { RemoteDevicePushRegistration } from "@sololab/remote-protocol";

export type RemoteTunnelMode = "quick" | "named";

export type RemoteTunnelState = "stopped" | "starting" | "running" | "error";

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
  pushRegistration?: RemoteDevicePushRegistration;
};

export type RemoteControlSettings = {
  enabled: boolean;
  preventSleep: boolean;
  port: number;
  tunnelMode: RemoteTunnelMode;
  namedTunnelHostname: string;
  hasNamedTunnelToken: boolean;
};

export type RemoteControlSettingsInput = {
  enabled?: boolean;
  preventSleep?: boolean;
  port?: number;
  tunnelMode?: RemoteTunnelMode;
  namedTunnelHostname?: string;
  /** 传非空字符串更新钥匙串中的 Tunnel Token；传空字符串清除；省略则保持原样。 */
  namedTunnelToken?: string;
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
