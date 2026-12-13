/**
 * Apple APNs 推送发送器（支持「本机 Node HTTP/2 直推苹果」与「无状态云端 Relay 代推」双模式）。
 *
 * 关键协议细节：
 * - JWT ES256 签名必须使用 `dsaEncoding: "ieee-p1363"`（64 字节定长 R||S），
 *   Node 默认的 DER 编码会被苹果 APNs 拒绝返回 `403 InvalidProviderToken`；
 * - 苹果规定同一 Team 的 Provider JWT 刷新间隔不得短于 20 分钟、有效期不超过 60 分钟，
 *   这里按密钥指纹缓存 50 分钟，避免触发 `429 TooManyProviderTokenUpdates`；
 * - 复用 HTTP/2 长连接，空闲或断连时自动重连。
 */
import { createHash, sign } from "node:crypto";
import { type ClientHttp2Session, connect as http2Connect } from "node:http2";
import type { RemotePushRelayRequest } from "@sololab/remote-protocol";
import type { RemoteApnsEnvironment } from "../shared/remote-control.ts";
import type { ResolvedApnsCredentials } from "./remote-control-store.ts";

const APNS_HOSTS: Record<RemoteApnsEnvironment, string> = {
  sandbox: "https://api.sandbox.push.apple.com",
  production: "https://api.push.apple.com",
};

const JWT_CACHE_TTL_MS = 50 * 60 * 1_000;
const REQUEST_TIMEOUT_MS = 10_000;

export type ApnsSendRequest = {
  environment?: RemoteApnsEnvironment;
  pushType: "alert" | "liveactivity";
  deviceToken: string;
  priority: 5 | 10;
  collapseId?: string;
  payload: Record<string, unknown>;
};

export type ApnsSendResult =
  | { ok: true; apnsId?: string }
  | { ok: false; status: number; reason: string; tokenInvalid: boolean };

/** 使用 Apple `.p8` 私钥签发符合 RFC 7515 / APNs 规范的 ES256 JWT。 */
export function createApnsProviderJwt(params: {
  teamId: string;
  keyId: string;
  p8Pem: string;
  issuedAtSec?: number;
}): string {
  const iat = params.issuedAtSec ?? Math.floor(Date.now() / 1_000);
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: "ES256", kid: params.keyId }),
    "utf8",
  ).toString("base64url");
  const claimsB64 = Buffer.from(JSON.stringify({ iss: params.teamId, iat }), "utf8").toString(
    "base64url",
  );
  const signingInput = `${headerB64}.${claimsB64}`;
  const signature = sign("sha256", Buffer.from(signingInput, "utf8"), {
    key: params.p8Pem,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `${signingInput}.${signature}`;
}

export class ApnsPushSender {
  readonly #sessions = new Map<string, ClientHttp2Session>();
  #cachedJwt: { cacheKey: string; token: string; expiresAtMs: number } | null = null;
  readonly #customOriginByEnv?: Partial<Record<RemoteApnsEnvironment, string>>;

  constructor(options?: { customOriginByEnv?: Partial<Record<RemoteApnsEnvironment, string>> }) {
    this.#customOriginByEnv = options?.customOriginByEnv;
  }

  close(): void {
    for (const session of this.#sessions.values()) {
      try {
        session.close();
      } catch {
        // 忽略已关闭会话。
      }
    }
    this.#sessions.clear();
  }

  async send(
    credentials: ResolvedApnsCredentials,
    request: ApnsSendRequest,
  ): Promise<ApnsSendResult> {
    if (credentials.mode === "disabled") {
      return {
        ok: false,
        status: 0,
        reason: "尚未启用 APNs 推送配置",
        tokenInvalid: false,
      };
    }

    const env = request.environment ?? credentials.environment;
    const topic =
      request.pushType === "liveactivity"
        ? `${credentials.bundleId}.push-type.liveactivity`
        : credentials.bundleId;

    if (credentials.mode === "relay") {
      return this.#sendViaRelay(credentials, env, topic, request);
    }

    return this.#sendDirectHttp2(credentials, env, topic, request);
  }

  #getOrMintJwt(creds: Extract<ResolvedApnsCredentials, { mode: "direct" }>): string {
    const p8Digest = createHash("sha256").update(creds.p8Pem, "utf8").digest("hex").slice(0, 16);
    const cacheKey = `${creds.teamId}:${creds.keyId}:${p8Digest}`;
    const nowMs = Date.now();
    if (
      this.#cachedJwt &&
      this.#cachedJwt.cacheKey === cacheKey &&
      nowMs < this.#cachedJwt.expiresAtMs
    ) {
      return this.#cachedJwt.token;
    }
    const token = createApnsProviderJwt({
      teamId: creds.teamId,
      keyId: creds.keyId,
      p8Pem: creds.p8Pem,
    });
    this.#cachedJwt = {
      cacheKey,
      token,
      expiresAtMs: nowMs + JWT_CACHE_TTL_MS,
    };
    return token;
  }

  #getSession(origin: string): ClientHttp2Session {
    const existing = this.#sessions.get(origin);
    if (existing && !existing.closed && !existing.destroyed) {
      return existing;
    }
    const session = http2Connect(origin);
    const cleanup = () => {
      if (this.#sessions.get(origin) === session) {
        this.#sessions.delete(origin);
      }
    };
    session.on("close", cleanup);
    session.on("error", cleanup);
    session.on("goaway", cleanup);
    this.#sessions.set(origin, session);
    return session;
  }

  async #sendDirectHttp2(
    creds: Extract<ResolvedApnsCredentials, { mode: "direct" }>,
    env: RemoteApnsEnvironment,
    topic: string,
    request: ApnsSendRequest,
  ): Promise<ApnsSendResult> {
    const origin = this.#customOriginByEnv?.[env] ?? APNS_HOSTS[env];
    let jwt: string;
    try {
      jwt = this.#getOrMintJwt(creds);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        reason: error instanceof Error ? error.message : String(error),
        tokenInvalid: false,
      };
    }

    const body = Buffer.from(JSON.stringify(request.payload), "utf8");

    return new Promise<ApnsSendResult>((resolve) => {
      let settled = false;
      const finish = (result: ApnsSendResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      let session: ClientHttp2Session;
      try {
        session = this.#getSession(origin);
      } catch (error) {
        finish({
          ok: false,
          status: 0,
          reason: error instanceof Error ? error.message : String(error),
          tokenInvalid: false,
        });
        return;
      }

      const headers: Record<string, string | number> = {
        ":method": "POST",
        ":path": `/3/device/${request.deviceToken.trim()}`,
        authorization: `bearer ${jwt}`,
        "apns-push-type": request.pushType,
        "apns-topic": topic,
        "apns-priority": String(request.priority),
        "content-type": "application/json",
        "content-length": body.byteLength,
      };
      if (request.collapseId) {
        headers["apns-collapse-id"] = request.collapseId;
      }

      const reqStream = session.request(headers);
      let status = 0;
      let apnsId: string | undefined;
      const chunks: Buffer[] = [];

      const timer = setTimeout(() => {
        try {
          reqStream.close();
        } catch {
          // 忽略关闭异常。
        }
        finish({
          ok: false,
          status: 0,
          reason: "APNs 请求超时",
          tokenInvalid: false,
        });
      }, REQUEST_TIMEOUT_MS);

      reqStream.on("response", (resHeaders) => {
        const rawStatus = resHeaders[":status"];
        status = typeof rawStatus === "number" ? rawStatus : Number(rawStatus ?? 0);
        const rawId = resHeaders["apns-id"];
        if (typeof rawId === "string") apnsId = rawId;
      });

      reqStream.on("data", (chunk: Buffer | string) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
      });

      reqStream.on("end", () => {
        if (status === 200) {
          finish({ ok: true, ...(apnsId ? { apnsId } : {}) });
          return;
        }
        const text = Buffer.concat(chunks).toString("utf8").trim();
        let reason = text || `HTTP ${status}`;
        try {
          const parsed = JSON.parse(text) as { reason?: string };
          if (parsed.reason) reason = parsed.reason;
        } catch {
          // 非 JSON 保持原文。
        }
        const tokenInvalid =
          status === 410 ||
          reason === "BadDeviceToken" ||
          reason === "Unregistered" ||
          reason === "DeviceTokenNotForTopic";
        finish({ ok: false, status, reason, tokenInvalid });
      });

      reqStream.on("error", (err) => {
        finish({
          ok: false,
          status,
          reason: err.message,
          tokenInvalid: false,
        });
      });

      reqStream.end(body);
    });
  }

  async #sendViaRelay(
    creds: Extract<ResolvedApnsCredentials, { mode: "relay" }>,
    env: RemoteApnsEnvironment,
    topic: string,
    request: ApnsSendRequest,
  ): Promise<ApnsSendResult> {
    const envelope: RemotePushRelayRequest = {
      environment: env,
      pushType: request.pushType,
      topic,
      deviceToken: request.deviceToken.trim(),
      priority: request.priority,
      ...(request.collapseId ? { collapseId: request.collapseId } : {}),
      payload: request.payload,
    };

    try {
      const res = await fetch(creds.relayUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(creds.relayToken ? { Authorization: `Bearer ${creds.relayToken}` } : {}),
        },
        body: JSON.stringify(envelope),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) {
        return { ok: true };
      }
      const data = (await res.json().catch(() => ({}))) as {
        reason?: string;
        error?: string;
        tokenInvalid?: boolean;
      };
      const reason = data.reason || data.error || `Relay HTTP ${res.status}`;
      return {
        ok: false,
        status: res.status,
        reason,
        tokenInvalid: Boolean(data.tokenInvalid || res.status === 410),
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        reason: error instanceof Error ? error.message : String(error),
        tokenInvalid: false,
      };
    }
  }
}
