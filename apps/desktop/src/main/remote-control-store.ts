/**
 * 远程操控配置的本地持久化与设备令牌校验存储。
 *
 * 安全原则：
 * - 手机配对成功后拿到的 256-bit Bearer Token 只给手机看一次，Mac 磁盘上只存它的 SHA-256 哈希；
 * - 每次请求鉴权时用 `crypto.timingSafeEqual` 做定长哈希对比，防时序侧信道；
 * - Cloudflare Tunnel Token、苹果 APNs `.p8` 私钥与推送中继 Token 统一存进 macOS 系统钥匙串
 *   （其中多行 `.p8` 私钥先做 Base64URL 单行编码再进 `security` CLI，避开换行符限制）。
 */
import {
  createHash,
  createPrivateKey,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  DEFAULT_REMOTE_PORT,
  normalizeRemoteBaseUrl,
  type RemoteDevicePushRegistration,
  remoteDevicePushRegistrationSchema,
} from "@sololab/remote-protocol";
import { z } from "zod";
import type {
  PairedRemoteDeviceView,
  RemoteApnsEnvironment,
  RemoteApnsMode,
  RemoteControlSettings,
  RemoteControlSettingsInput,
  RemoteTunnelMode,
} from "../shared/remote-control.ts";
import type { NotesAISecrets } from "./notes-ai-keychain.ts";

const KEYCHAIN_TUNNEL_TOKEN_ACCOUNT = "remote-named-tunnel-token";
const KEYCHAIN_APNS_P8_ACCOUNT = "remote-apns-p8-key";
const KEYCHAIN_APNS_RELAY_TOKEN_ACCOUNT = "remote-apns-relay-token";
const LAST_SEEN_PERSIST_INTERVAL_MS = 60_000;
const DEFAULT_IOS_BUNDLE_ID = "com.sololab.mobile";

export type StoredPairedDevice = {
  deviceId: string;
  name: string;
  tokenSha256: string;
  pairedAt: string;
  lastSeenAt: string;
  pushRegistration?: RemoteDevicePushRegistration;
};

type StoredApnsConfig = {
  mode: RemoteApnsMode;
  environment: RemoteApnsEnvironment;
  bundleId: string;
  teamId: string;
  keyId: string;
  relayUrl: string;
  notifyOnPermission: boolean;
  notifyOnTurnFinish: boolean;
  liveActivitiesEnabled: boolean;
};

type StoredRemoteControlFile = {
  enabled: boolean;
  preventSleep: boolean;
  port: number;
  tunnelMode: RemoteTunnelMode;
  namedTunnelHostname: string;
  apns: StoredApnsConfig;
  devices: StoredPairedDevice[];
};

const storedPairedDeviceSchema = z.object({
  deviceId: z.string().min(1),
  name: z.string().min(1).max(80),
  tokenSha256: z.string().regex(/^[0-9a-f]{64}$/),
  pairedAt: z.string().min(1),
  lastSeenAt: z.string().min(1),
  pushRegistration: remoteDevicePushRegistrationSchema.optional(),
});

const defaultApnsConfig = (): StoredApnsConfig => ({
  mode: "disabled",
  environment: "sandbox",
  bundleId: DEFAULT_IOS_BUNDLE_ID,
  teamId: "",
  keyId: "",
  relayUrl: "",
  notifyOnPermission: true,
  notifyOnTurnFinish: true,
  liveActivitiesEnabled: true,
});

const storedApnsSchema = z
  .object({
    mode: z.enum(["disabled", "direct", "relay"]).default("disabled"),
    environment: z.enum(["sandbox", "production"]).default("sandbox"),
    bundleId: z.string().default(DEFAULT_IOS_BUNDLE_ID),
    teamId: z.string().default(""),
    keyId: z.string().default(""),
    relayUrl: z.string().default(""),
    notifyOnPermission: z.boolean().default(true),
    notifyOnTurnFinish: z.boolean().default(true),
    liveActivitiesEnabled: z.boolean().default(true),
  })
  .default(() => defaultApnsConfig());

const storedFileSchema = z.object({
  enabled: z.boolean().default(false),
  preventSleep: z.boolean().default(true),
  port: z.number().int().min(1024).max(65535).default(DEFAULT_REMOTE_PORT),
  tunnelMode: z.enum(["quick", "named"]).default("quick"),
  namedTunnelHostname: z.string().default(""),
  apns: storedApnsSchema,
  devices: z.array(storedPairedDeviceSchema).default([]),
});

function sha256Hex(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

function defaultStoredConfig(): StoredRemoteControlFile {
  return {
    enabled: false,
    preventSleep: true,
    port: DEFAULT_REMOTE_PORT,
    tunnelMode: "quick",
    namedTunnelHostname: "",
    apns: defaultApnsConfig(),
    devices: [],
  };
}

/** 校验并规范化用户粘贴的 Apple `.p8` ECDSA P-256 私钥 PEM 文本。 */
export function normalizeApnsP8Pem(raw: string): string {
  const trimmed = raw.replace(/\r\n?/g, "\n").trim();
  if (!trimmed) throw new Error("APNs .p8 私钥不能为空");
  const pem = trimmed.includes("-----BEGIN PRIVATE KEY-----")
    ? trimmed
    : `-----BEGIN PRIVATE KEY-----\n${trimmed}\n-----END PRIVATE KEY-----`;
  try {
    const keyObj = createPrivateKey({ key: pem, format: "pem" });
    if (keyObj.asymmetricKeyType !== "ec") {
      throw new Error("密钥类型不是椭圆曲线（EC P-256）");
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`APNs .p8 私钥无法解析：${detail}`);
  }
  return pem;
}

export type ResolvedApnsCredentials =
  | { mode: "disabled" }
  | {
      mode: "direct";
      environment: RemoteApnsEnvironment;
      bundleId: string;
      teamId: string;
      keyId: string;
      p8Pem: string;
    }
  | {
      mode: "relay";
      environment: RemoteApnsEnvironment;
      bundleId: string;
      relayUrl: string;
      relayToken?: string;
    };

export class RemoteControlStore {
  readonly #filePath: string;
  readonly #secrets: NotesAISecrets;
  #data: StoredRemoteControlFile = defaultStoredConfig();
  #loaded = false;
  #loading: Promise<void> | undefined;
  #cachedTunnelToken: string | undefined;
  #cachedApnsP8Pem: string | undefined;
  #cachedRelayToken: string | undefined;
  readonly #lastPersistedSeenMs = new Map<string, number>();

  constructor(options: { filePath: string; secrets: NotesAISecrets }) {
    this.#filePath = options.filePath;
    this.#secrets = options.secrets;
  }

  async ensureLoaded(): Promise<void> {
    if (this.#loaded) return;
    this.#loading ??= this.#loadFromDisk().finally(() => {
      this.#loading = undefined;
    });
    await this.#loading;
  }

  async #loadFromDisk(): Promise<void> {
    try {
      const text = await readFile(this.#filePath, "utf8");
      const parsed = storedFileSchema.safeParse(JSON.parse(text));
      if (parsed.success) {
        this.#data = parsed.data;
      }
    } catch {
      this.#data = defaultStoredConfig();
    }

    const readSecretSafe = async (account: string): Promise<string | undefined> => {
      try {
        return (await this.#secrets.read(account))?.trim() || undefined;
      } catch {
        return undefined;
      }
    };

    const [tunnelToken, encodedP8, relayToken] = await Promise.all([
      readSecretSafe(KEYCHAIN_TUNNEL_TOKEN_ACCOUNT),
      readSecretSafe(KEYCHAIN_APNS_P8_ACCOUNT),
      readSecretSafe(KEYCHAIN_APNS_RELAY_TOKEN_ACCOUNT),
    ]);

    this.#cachedTunnelToken = tunnelToken;
    this.#cachedRelayToken = relayToken;
    if (encodedP8) {
      try {
        this.#cachedApnsP8Pem = Buffer.from(encodedP8, "base64url").toString("utf8");
      } catch {
        this.#cachedApnsP8Pem = undefined;
      }
    } else {
      this.#cachedApnsP8Pem = undefined;
    }

    this.#loaded = true;
  }

  async #persist(): Promise<void> {
    const dir = dirname(this.#filePath);
    await mkdir(dir, { recursive: true });
    const tmpPath = `${this.#filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmpPath, `${JSON.stringify(this.#data, null, 2)}\n`, "utf8");
    await rename(tmpPath, this.#filePath);
  }

  async getSettings(): Promise<RemoteControlSettings> {
    await this.ensureLoaded();
    return {
      enabled: this.#data.enabled,
      preventSleep: this.#data.preventSleep,
      port: this.#data.port,
      tunnelMode: this.#data.tunnelMode,
      namedTunnelHostname: this.#data.namedTunnelHostname,
      hasNamedTunnelToken: Boolean(this.#cachedTunnelToken),
      apns: {
        mode: this.#data.apns.mode,
        environment: this.#data.apns.environment,
        bundleId: this.#data.apns.bundleId || DEFAULT_IOS_BUNDLE_ID,
        teamId: this.#data.apns.teamId,
        keyId: this.#data.apns.keyId,
        hasP8Key: Boolean(this.#cachedApnsP8Pem),
        relayUrl: this.#data.apns.relayUrl,
        hasRelayToken: Boolean(this.#cachedRelayToken),
        notifyOnPermission: this.#data.apns.notifyOnPermission,
        notifyOnTurnFinish: this.#data.apns.notifyOnTurnFinish,
        liveActivitiesEnabled: this.#data.apns.liveActivitiesEnabled,
      },
    };
  }

  async getNamedTunnelToken(): Promise<string | undefined> {
    await this.ensureLoaded();
    return this.#cachedTunnelToken;
  }

  async resolveApnsCredentials(): Promise<ResolvedApnsCredentials> {
    await this.ensureLoaded();
    const apns = this.#data.apns;
    const bundleId = apns.bundleId.trim() || DEFAULT_IOS_BUNDLE_ID;
    if (apns.mode === "direct") {
      if (!apns.teamId || !apns.keyId || !this.#cachedApnsP8Pem) {
        return { mode: "disabled" };
      }
      return {
        mode: "direct",
        environment: apns.environment,
        bundleId,
        teamId: apns.teamId,
        keyId: apns.keyId,
        p8Pem: this.#cachedApnsP8Pem,
      };
    }
    if (apns.mode === "relay") {
      if (!apns.relayUrl) return { mode: "disabled" };
      return {
        mode: "relay",
        environment: apns.environment,
        bundleId,
        relayUrl: apns.relayUrl,
        ...(this.#cachedRelayToken ? { relayToken: this.#cachedRelayToken } : {}),
      };
    }
    return { mode: "disabled" };
  }

  async saveSettings(input: RemoteControlSettingsInput): Promise<RemoteControlSettings> {
    await this.ensureLoaded();
    const next: StoredRemoteControlFile = {
      ...this.#data,
      apns: { ...this.#data.apns },
    };

    if (input.enabled !== undefined) {
      next.enabled = Boolean(input.enabled);
    }
    if (input.preventSleep !== undefined) {
      next.preventSleep = Boolean(input.preventSleep);
    }
    if (input.port !== undefined) {
      const port = Math.trunc(input.port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) {
        throw new Error("监听端口需在 1024 到 65535 之间");
      }
      next.port = port;
    }
    if (input.tunnelMode !== undefined) {
      if (input.tunnelMode !== "quick" && input.tunnelMode !== "named") {
        throw new Error("不支持的隧道模式");
      }
      next.tunnelMode = input.tunnelMode;
    }
    if (input.namedTunnelHostname !== undefined) {
      const rawHost = input.namedTunnelHostname.trim();
      if (!rawHost) {
        next.namedTunnelHostname = "";
      } else {
        const withScheme = /^https?:\/\//i.test(rawHost) ? rawHost : `https://${rawHost}`;
        next.namedTunnelHostname = normalizeRemoteBaseUrl(withScheme);
      }
    }

    if (input.namedTunnelToken !== undefined) {
      const trimmedToken = input.namedTunnelToken.trim();
      if (!trimmedToken) {
        await this.#secrets.delete?.(KEYCHAIN_TUNNEL_TOKEN_ACCOUNT);
        this.#cachedTunnelToken = undefined;
      } else {
        if (/[\r\n\0]/.test(trimmedToken)) {
          throw new Error("Tunnel Token 格式不合法");
        }
        await this.#secrets.write(KEYCHAIN_TUNNEL_TOKEN_ACCOUNT, trimmedToken);
        this.#cachedTunnelToken = trimmedToken;
      }
    }

    if (input.apns) {
      const a = input.apns;
      if (a.mode !== undefined) {
        if (a.mode !== "disabled" && a.mode !== "direct" && a.mode !== "relay") {
          throw new Error("不支持的 APNs 推送模式");
        }
        next.apns.mode = a.mode;
      }
      if (a.environment !== undefined) {
        if (a.environment !== "sandbox" && a.environment !== "production") {
          throw new Error("不支持的 APNs 环境");
        }
        next.apns.environment = a.environment;
      }
      if (a.bundleId !== undefined) {
        next.apns.bundleId = a.bundleId.trim() || DEFAULT_IOS_BUNDLE_ID;
      }
      if (a.teamId !== undefined) {
        const tid = a.teamId.trim().toUpperCase();
        if (tid && !/^[A-Z0-9]{10}$/.test(tid)) {
          throw new Error("Apple Team ID 应为 10 位字母或数字");
        }
        next.apns.teamId = tid;
      }
      if (a.keyId !== undefined) {
        const kid = a.keyId.trim().toUpperCase();
        if (kid && !/^[A-Z0-9]{10}$/.test(kid)) {
          throw new Error("APNs Key ID 应为 10 位字母或数字");
        }
        next.apns.keyId = kid;
      }
      if (a.relayUrl !== undefined) {
        const rawRelay = a.relayUrl.trim();
        if (!rawRelay) {
          next.apns.relayUrl = "";
        } else {
          const withScheme = /^https?:\/\//i.test(rawRelay) ? rawRelay : `https://${rawRelay}`;
          next.apns.relayUrl = normalizeRemoteBaseUrl(withScheme);
        }
      }
      if (a.notifyOnPermission !== undefined) {
        next.apns.notifyOnPermission = Boolean(a.notifyOnPermission);
      }
      if (a.notifyOnTurnFinish !== undefined) {
        next.apns.notifyOnTurnFinish = Boolean(a.notifyOnTurnFinish);
      }
      if (a.liveActivitiesEnabled !== undefined) {
        next.apns.liveActivitiesEnabled = Boolean(a.liveActivitiesEnabled);
      }

      if (a.p8Key !== undefined) {
        const rawP8 = a.p8Key.trim();
        if (!rawP8) {
          await this.#secrets.delete?.(KEYCHAIN_APNS_P8_ACCOUNT);
          this.#cachedApnsP8Pem = undefined;
        } else {
          const normalizedPem = normalizeApnsP8Pem(rawP8);
          const encoded = Buffer.from(normalizedPem, "utf8").toString("base64url");
          await this.#secrets.write(KEYCHAIN_APNS_P8_ACCOUNT, encoded);
          this.#cachedApnsP8Pem = normalizedPem;
        }
      }

      if (a.relayToken !== undefined) {
        const trimmedRelayToken = a.relayToken.trim();
        if (!trimmedRelayToken) {
          await this.#secrets.delete?.(KEYCHAIN_APNS_RELAY_TOKEN_ACCOUNT);
          this.#cachedRelayToken = undefined;
        } else {
          if (/[\r\n\0]/.test(trimmedRelayToken)) {
            throw new Error("Relay Token 格式不合法");
          }
          await this.#secrets.write(KEYCHAIN_APNS_RELAY_TOKEN_ACCOUNT, trimmedRelayToken);
          this.#cachedRelayToken = trimmedRelayToken;
        }
      }

      if (next.apns.mode === "direct") {
        if (!next.apns.teamId || !next.apns.keyId || !this.#cachedApnsP8Pem) {
          throw new Error("开启本机直推 APNs 时，需完整填写 Team ID、Key ID 与 .p8 私钥");
        }
      } else if (next.apns.mode === "relay" && !next.apns.relayUrl) {
        throw new Error("开启推送中继模式时，请填写推送中继 HTTPS 地址");
      }
    }

    if (next.enabled && next.tunnelMode === "named") {
      if (!next.namedTunnelHostname) {
        throw new Error("使用固定域名隧道时，请先填写绑定的 https:// 域名");
      }
      if (!this.#cachedTunnelToken) {
        throw new Error("使用固定域名隧道时，请先填写 Cloudflare Tunnel Token");
      }
    }

    this.#data = next;
    await this.#persist();
    return this.getSettings();
  }

  /** 新配对一台手机：返回一次性明文 accessToken，磁盘只写入 SHA-256 摘要。 */
  async issueDevice(deviceName: string): Promise<{
    deviceId: string;
    accessToken: string;
    device: StoredPairedDevice;
  }> {
    await this.ensureLoaded();
    const cleanName = deviceName.trim().slice(0, 80) || "iPhone";
    const deviceId = randomUUID();
    const accessToken = randomBytes(32).toString("base64url");
    const now = new Date().toISOString();
    const record: StoredPairedDevice = {
      deviceId,
      name: cleanName,
      tokenSha256: sha256Hex(accessToken),
      pairedAt: now,
      lastSeenAt: now,
    };
    this.#data = {
      ...this.#data,
      devices: [record, ...this.#data.devices],
    };
    this.#lastPersistedSeenMs.set(deviceId, Date.now());
    await this.#persist();
    return { deviceId, accessToken, device: record };
  }

  /** 校验请求携带的 Bearer Token，命中则返回设备记录并按分钟节流刷新活跃时间。 */
  async authenticateToken(rawToken: string): Promise<StoredPairedDevice | null> {
    await this.ensureLoaded();
    const trimmed = rawToken.trim();
    if (trimmed.length < 24 || trimmed.length > 256) return null;
    const incomingBuf = Buffer.from(sha256Hex(trimmed), "hex");

    let matched: StoredPairedDevice | undefined;
    for (const candidate of this.#data.devices) {
      const storedBuf = Buffer.from(candidate.tokenSha256, "hex");
      if (storedBuf.length === incomingBuf.length && timingSafeEqual(storedBuf, incomingBuf)) {
        matched = candidate;
        break;
      }
    }
    if (!matched) return null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    matched.lastSeenAt = nowIso;
    const prevPersist = this.#lastPersistedSeenMs.get(matched.deviceId) ?? 0;
    if (nowMs - prevPersist >= LAST_SEEN_PERSIST_INTERVAL_MS) {
      this.#lastPersistedSeenMs.set(matched.deviceId, nowMs);
      void this.#persist().catch(() => {});
    }
    return matched;
  }

  async revokeDevice(deviceId: string): Promise<boolean> {
    await this.ensureLoaded();
    const before = this.#data.devices.length;
    this.#data = {
      ...this.#data,
      devices: this.#data.devices.filter((item) => item.deviceId !== deviceId),
    };
    this.#lastPersistedSeenMs.delete(deviceId);
    if (this.#data.devices.length === before) return false;
    await this.#persist();
    return true;
  }

  async updatePushRegistration(
    deviceId: string,
    registration: RemoteDevicePushRegistration,
  ): Promise<boolean> {
    await this.ensureLoaded();
    const idx = this.#data.devices.findIndex((item) => item.deviceId === deviceId);
    if (idx < 0) return false;
    const target = this.#data.devices[idx] as StoredPairedDevice;
    const updated: StoredPairedDevice = {
      ...target,
      pushRegistration: {
        ...target.pushRegistration,
        ...registration,
      },
    };
    this.#data = {
      ...this.#data,
      devices: this.#data.devices.map((item, i) => (i === idx ? updated : item)),
    };
    await this.#persist();
    return true;
  }

  /** 当 APNs 返回 410 Unregistered 时自动清理已失效的设备推送令牌。 */
  async clearInvalidPushToken(deviceId: string, badToken: string): Promise<void> {
    await this.ensureLoaded();
    let changed = false;
    const devices = this.#data.devices.map((item) => {
      if (item.deviceId !== deviceId || !item.pushRegistration) return item;
      const nextReg = { ...item.pushRegistration };
      if (nextReg.apnsDeviceToken === badToken) {
        delete nextReg.apnsDeviceToken;
        changed = true;
      }
      if (nextReg.liveActivityPushToStartToken === badToken) {
        delete nextReg.liveActivityPushToStartToken;
        changed = true;
      }
      return changed ? { ...item, pushRegistration: nextReg } : item;
    });
    if (changed) {
      this.#data = { ...this.#data, devices };
      await this.#persist().catch(() => {});
    }
  }

  async listStoredDevices(): Promise<StoredPairedDevice[]> {
    await this.ensureLoaded();
    return [...this.#data.devices];
  }

  async listDevices(onlineDeviceIds: ReadonlySet<string>): Promise<PairedRemoteDeviceView[]> {
    await this.ensureLoaded();
    return this.#data.devices.map((item) => ({
      deviceId: item.deviceId,
      name: item.name,
      pairedAt: item.pairedAt,
      lastSeenAt: item.lastSeenAt,
      online: onlineDeviceIds.has(item.deviceId),
      pushRegistered: Boolean(item.pushRegistration?.apnsDeviceToken),
      liveActivityCapable: Boolean(item.pushRegistration?.liveActivityPushToStartToken),
      ...(item.pushRegistration ? { pushRegistration: item.pushRegistration } : {}),
    }));
  }
}
