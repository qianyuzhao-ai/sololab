/**
 * 远程操控配置的本地持久化与设备令牌校验存储。
 *
 * 安全原则：
 * - 手机配对成功后拿到的 256-bit Bearer Token 只给手机看一次，Mac 磁盘上只存它的 SHA-256 哈希；
 * - 每次请求鉴权时用 `crypto.timingSafeEqual` 做定长哈希对比，防时序侧信道；
 * - 固定域名隧道（Named Tunnel）的 Cloudflare Tunnel Token 存进 macOS 系统钥匙串，不落 JSON 明文。
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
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
  RemoteControlSettings,
  RemoteControlSettingsInput,
  RemoteTunnelMode,
} from "../shared/remote-control.ts";
import type { NotesAISecrets } from "./notes-ai-keychain.ts";

const KEYCHAIN_TUNNEL_TOKEN_ACCOUNT = "remote-named-tunnel-token";
const LAST_SEEN_PERSIST_INTERVAL_MS = 60_000;

export type StoredPairedDevice = {
  deviceId: string;
  name: string;
  tokenSha256: string;
  pairedAt: string;
  lastSeenAt: string;
  pushRegistration?: RemoteDevicePushRegistration;
};

type StoredRemoteControlFile = {
  enabled: boolean;
  preventSleep: boolean;
  port: number;
  tunnelMode: RemoteTunnelMode;
  namedTunnelHostname: string;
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

const storedFileSchema = z.object({
  enabled: z.boolean().default(false),
  preventSleep: z.boolean().default(true),
  port: z.number().int().min(1024).max(65535).default(DEFAULT_REMOTE_PORT),
  tunnelMode: z.enum(["quick", "named"]).default("quick"),
  namedTunnelHostname: z.string().default(""),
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
    devices: [],
  };
}

export class RemoteControlStore {
  readonly #filePath: string;
  readonly #secrets: NotesAISecrets;
  #data: StoredRemoteControlFile = defaultStoredConfig();
  #loaded = false;
  #loading: Promise<void> | undefined;
  #hasTunnelToken = false;
  #cachedTunnelToken: string | undefined;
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
    try {
      const token = await this.#secrets.read(KEYCHAIN_TUNNEL_TOKEN_ACCOUNT);
      this.#cachedTunnelToken = token?.trim() || undefined;
      this.#hasTunnelToken = Boolean(this.#cachedTunnelToken);
    } catch {
      this.#cachedTunnelToken = undefined;
      this.#hasTunnelToken = false;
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
      hasNamedTunnelToken: this.#hasTunnelToken,
    };
  }

  async getNamedTunnelToken(): Promise<string | undefined> {
    await this.ensureLoaded();
    return this.#cachedTunnelToken;
  }

  async saveSettings(input: RemoteControlSettingsInput): Promise<RemoteControlSettings> {
    await this.ensureLoaded();
    const next: StoredRemoteControlFile = { ...this.#data };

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
        this.#hasTunnelToken = false;
      } else {
        if (/[\r\n\0]/.test(trimmedToken)) {
          throw new Error("Tunnel Token 格式不合法");
        }
        await this.#secrets.write(KEYCHAIN_TUNNEL_TOKEN_ACCOUNT, trimmedToken);
        this.#cachedTunnelToken = trimmedToken;
        this.#hasTunnelToken = true;
      }
    }

    if (next.enabled && next.tunnelMode === "named") {
      if (!next.namedTunnelHostname) {
        throw new Error("使用固定域名隧道时，请先填写绑定的 https:// 域名");
      }
      if (!this.#hasTunnelToken) {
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

  async listDevices(onlineDeviceIds: ReadonlySet<string>): Promise<PairedRemoteDeviceView[]> {
    await this.ensureLoaded();
    return this.#data.devices.map((item) => ({
      deviceId: item.deviceId,
      name: item.name,
      pairedAt: item.pairedAt,
      lastSeenAt: item.lastSeenAt,
      online: onlineDeviceIds.has(item.deviceId),
      pushRegistered: Boolean(
        item.pushRegistration?.apnsDeviceToken ||
          item.pushRegistration?.liveActivityPushToStartToken,
      ),
      ...(item.pushRegistration ? { pushRegistration: item.pushRegistration } : {}),
    }));
  }
}
