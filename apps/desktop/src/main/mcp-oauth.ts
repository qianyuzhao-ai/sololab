/**
 * 远程 MCP（Streamable HTTP / SSE）的 OAuth 2.1 授权管理器：
 * 1. 按规范化后的服务 URL 持久化保存 OAuth 令牌、动态注册的客户端信息和元数据发现结果（独立存放在 0600 权限文件，不暴露原始令牌给前端）；
 * 2. 发起浏览器授权时在 127.0.0.1 拉起一次性回环回调服务，调系统默认浏览器完成登录并换取 access_token / refresh_token；
 * 3. 在测试连接与 ACP 会话挂载前自动复用或静默刷新令牌。
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import {
  auth,
  discoverOAuthServerInfo,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  UnauthorizedError,
} from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { z } from "zod";
import type { McpKeyValue, McpOAuthStatus } from "../shared/mcp.ts";
import { mt } from "./i18n/index.ts";
import { getMainLocale } from "./locale.ts";

const DEFAULT_AUTH_TIMEOUT_MS = 180_000;
const TOKEN_REFRESH_BUFFER_MS = 60_000;
const CALLBACK_PATH = "/oauth/callback";

type StoredOAuthRecord = {
  tokens?: OAuthTokens;
  expiresAt?: number;
  clientInformation?: OAuthClientInformationMixed;
  discoveryState?: OAuthDiscoveryState;
  updatedAt: string;
};

type PersistedOAuthStore = {
  records: Record<string, StoredOAuthRecord>;
};

const storedRecordSchema = z.object({
  tokens: z.record(z.string(), z.unknown()).optional(),
  expiresAt: z.number().optional(),
  clientInformation: z.record(z.string(), z.unknown()).optional(),
  discoveryState: z.record(z.string(), z.unknown()).optional(),
  updatedAt: z.string(),
});

const storedStoreSchema = z.object({
  records: z.record(z.string(), storedRecordSchema).optional(),
});

type PendingAuthorization = {
  cancel: (reason?: string) => void;
};

export type McpOAuthManagerOptions = {
  /** OAuth 凭证持久化文件路径（默认放在 mcp-config.json 同目录的 mcp-oauth.json）。 */
  file: string;
  /** 打开外部浏览器的回调；主进程传 shell.openExternal，测试里可注入假实现。 */
  openExternal: (url: string) => Promise<void>;
  /** 等待用户在浏览器里完成授权回调的超时时间，默认 3 分钟。 */
  authTimeoutMs?: number;
  /** 客户端名称，用于动态客户端注册（DCR）时展示在授权确认页上。 */
  clientName?: string;
};

/** 规范化远程 MCP URL 作为 OAuth 凭证索引键，避免尾随斜杠或大小写差异导致查不到令牌。 */
export function normalizeOAuthServerKey(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  parsed.hash = "";
  return parsed.toString();
}

/** 判断用户是否已经手动配了 Authorization 请求头；手动配了就尊重用户配置，不覆盖。 */
export function hasExplicitAuthorizationHeader(headers?: readonly McpKeyValue[]): boolean {
  if (!headers) return false;
  return headers.some((item) => item.name.trim().toLowerCase() === "authorization");
}

function buildHeadersInit(headers?: readonly McpKeyValue[]): Record<string, string> | undefined {
  if (!headers || headers.length === 0) return undefined;
  const record: Record<string, string> = {};
  for (const item of headers) {
    record[item.name] = item.value;
  }
  return record;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderCallbackHtml(options: { title: string; message: string; ok: boolean }): string {
  const accent = options.ok ? "#10b981" : "#ef4444";
  const badge = options.ok ? mt("oauth.badge.ok") : mt("oauth.badge.fail");
  const lang = getMainLocale();
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(options.title)} · SoloLab</title>
  <style>
    :root { color-scheme: dark light; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
      background: #18181b;
      color: #f4f4f5;
      padding: 24px;
    }
    .card {
      max-width: 420px;
      width: 100%;
      border-radius: 14px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: #27272a;
      padding: 24px;
      box-sizing: border-box;
    }
    .badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      color: ${accent};
      margin-bottom: 10px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 18px;
      font-weight: 600;
    }
    p {
      margin: 0;
      font-size: 14px;
      line-height: 1.6;
      color: #a1a1aa;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${escapeHtml(badge)}</div>
    <h1>${escapeHtml(options.title)}</h1>
    <p>${escapeHtml(options.message)}</p>
  </div>
</body>
</html>`;
}

function isHttp401Error(error: unknown): boolean {
  if (error instanceof UnauthorizedError) return true;
  if (typeof error === "object" && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (code === 401) return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /\b401\b|\bUnauthorized\b/i.test(message);
}

export class McpOAuthManager {
  readonly #file: string;
  readonly #openExternal: (url: string) => Promise<void>;
  readonly #authTimeoutMs: number;
  readonly #clientName: string;
  readonly #pending = new Map<string, PendingAuthorization>();
  #writes: Promise<void> = Promise.resolve();

  constructor(options: McpOAuthManagerOptions) {
    this.#file = options.file;
    this.#openExternal = options.openExternal;
    this.#authTimeoutMs = options.authTimeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS;
    this.#clientName = options.clientName ?? "SoloLab";
  }

  /** 读取某个远程 MCP 的授权状态摘要（给前端展示用，不含令牌明文）。 */
  async getStatus(rawUrl: string): Promise<McpOAuthStatus | undefined> {
    const key = normalizeOAuthServerKey(rawUrl);
    const store = await this.#readStore();
    return this.#toStatus(store.records[key]);
  }

  /** 批量读取所有已保存远程 MCP 的授权状态映射（key 为规范化 URL）。 */
  async getAllStatuses(): Promise<Map<string, McpOAuthStatus>> {
    const store = await this.#readStore();
    const map = new Map<string, McpOAuthStatus>();
    for (const [key, record] of Object.entries(store.records)) {
      const status = this.#toStatus(record);
      if (status) map.set(key, status);
    }
    return map;
  }

  /** 判断某个远程 MCP 是否已有已保存的 OAuth 令牌。 */
  async hasStoredTokens(rawUrl: string): Promise<boolean> {
    const key = normalizeOAuthServerKey(rawUrl);
    const store = await this.#readStore();
    return Boolean(store.records[key]?.tokens?.access_token);
  }

  /**
   * 探测远端 MCP 是否支持 OAuth 2.1（通过 RFC 9728 受保护资源元数据或 RFC 8414 授权服务器元数据）。
   * 用来区分「需要浏览器 OAuth 登录的 401」和「需要手动填 API Key 请求头的普通 401」。
   */
  async supportsOAuth(rawUrl: string, error: unknown): Promise<boolean> {
    if (!isHttp401Error(error)) return false;
    try {
      const info = await discoverOAuthServerInfo(new URL(normalizeOAuthServerKey(rawUrl)));
      return Boolean(info.resourceMetadata || info.authorizationServerMetadata);
    } catch {
      return false;
    }
  }

  /**
   * 创建一个不会弹出浏览器的静默 OAuthClientProvider：
   * - 已有 token 时直接复用；
   * - token 失效但有 refresh_token 时自动静默刷新并落盘；
   * - 需要交互式登录时只记录标记，不弹窗，方便上层返回 `authRequired: true`。
   */
  createSilentProvider(rawUrl: string): {
    provider: OAuthClientProvider;
    didRequireInteractiveAuth: () => boolean;
  } {
    const key = normalizeOAuthServerKey(rawUrl);
    let interactiveRequired = false;
    let verifier = "";

    const provider: OAuthClientProvider = {
      get redirectUrl() {
        return `http://127.0.0.1${CALLBACK_PATH}`;
      },
      get clientMetadata(): OAuthClientMetadata {
        return {
          client_name: "SoloLab",
          redirect_uris: [`http://127.0.0.1${CALLBACK_PATH}`],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        };
      },
      clientInformation: async () => {
        const record = await this.#getRecord(key);
        return record?.clientInformation;
      },
      saveClientInformation: async (clientInformation) => {
        await this.#patchRecord(key, (record) => ({
          ...record,
          clientInformation,
        }));
      },
      tokens: async () => {
        const record = await this.#getRecord(key);
        return record?.tokens;
      },
      saveTokens: async (tokens) => {
        await this.#saveTokens(key, tokens);
      },
      redirectToAuthorization: () => {
        interactiveRequired = true;
      },
      saveCodeVerifier: (codeVerifier) => {
        verifier = codeVerifier;
      },
      codeVerifier: () => verifier,
      discoveryState: async () => {
        const record = await this.#getRecord(key);
        return record?.discoveryState;
      },
      saveDiscoveryState: async (discoveryState) => {
        await this.#patchRecord(key, (record) => ({
          ...record,
          discoveryState,
        }));
      },
      invalidateCredentials: async (scope) => {
        await this.#invalidate(key, scope);
      },
    };

    return {
      provider,
      didRequireInteractiveAuth: () => interactiveRequired,
    };
  }

  /**
   * 为 ACP 会话挂载获取有效的 Bearer access_token：
   * - 令牌未过期直接返回；
   * - 临近过期或已过期且有 refresh_token 时尝试静默刷新；
   * - 失败或未授权时返回 undefined，不阻塞会话创建。
   */
  async getValidAccessToken(rawUrl: string): Promise<string | undefined> {
    const key = normalizeOAuthServerKey(rawUrl);
    const record = await this.#getRecord(key);
    const tokens = record?.tokens;
    if (!record || !tokens?.access_token) return undefined;

    const needsRefresh =
      typeof record.expiresAt === "number" &&
      Date.now() >= record.expiresAt - TOKEN_REFRESH_BUFFER_MS;
    if (!needsRefresh || !tokens.refresh_token) {
      return tokens.access_token;
    }

    const { provider } = this.createSilentProvider(key);
    try {
      const result = await auth(provider, { serverUrl: new URL(key) });
      if (result === "AUTHORIZED") {
        const refreshed = await this.#getRecord(key);
        if (refreshed?.tokens?.access_token) {
          return refreshed.tokens.access_token;
        }
      }
    } catch {
      // 刷新失败时回退到已有 token，由实际请求决定是否报错
    }
    return tokens.access_token;
  }

  /**
   * 启动完整的远程 MCP OAuth 2.1 浏览器授权流程：
   * 1. 在 127.0.0.1 绑定随机端口等待授权回调；
   * 2. 连接远端 MCP 触发 401 -> 元数据发现 -> 动态客户端注册 -> 打开系统默认浏览器；
   * 3. 收到回调中的 authorization code 后换取并持久化 OAuth 令牌。
   */
  async authorize(options: {
    url: string;
    transport: "http" | "sse";
    headers?: readonly McpKeyValue[];
  }): Promise<void> {
    const key = normalizeOAuthServerKey(options.url);
    // 如果同一个服务已有未完成的授权等待，先取消旧的，避免回环端口残留
    this.cancel(key);

    const callbackServer = await this.#startCallbackServer();
    const redirectUrl = callbackServer.redirectUrl;
    const expectedState = randomBytes(24).toString("base64url");

    // 发起新一轮交互式授权前清掉旧令牌；如果已注册客户端的 redirect_uris 不包含当前回环端口，也一并重注册
    await this.#prepareForInteractiveAuth(key, redirectUrl);

    const clientName = this.#clientName;
    let verifier = "";
    let openedBrowser = false;
    let browserOpenError: unknown;

    const provider: OAuthClientProvider = {
      get redirectUrl() {
        return redirectUrl;
      },
      get clientMetadata(): OAuthClientMetadata {
        return {
          client_name: clientName,
          redirect_uris: [redirectUrl],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        };
      },
      state: () => expectedState,
      clientInformation: async () => {
        const record = await this.#getRecord(key);
        return record?.clientInformation;
      },
      saveClientInformation: async (clientInformation) => {
        await this.#patchRecord(key, (record) => ({
          ...record,
          clientInformation,
        }));
      },
      tokens: async () => {
        const record = await this.#getRecord(key);
        return record?.tokens;
      },
      saveTokens: async (tokens) => {
        await this.#saveTokens(key, tokens);
      },
      redirectToAuthorization: async (authorizationUrl) => {
        openedBrowser = true;
        try {
          await this.#openExternal(authorizationUrl.toString());
        } catch (error) {
          browserOpenError = error;
          throw error;
        }
      },
      saveCodeVerifier: (codeVerifier) => {
        verifier = codeVerifier;
      },
      codeVerifier: () => verifier,
      discoveryState: async () => {
        const record = await this.#getRecord(key);
        return record?.discoveryState;
      },
      saveDiscoveryState: async (discoveryState) => {
        await this.#patchRecord(key, (record) => ({
          ...record,
          discoveryState,
        }));
      },
      invalidateCredentials: async (scope) => {
        await this.#invalidate(key, scope);
      },
    };

    const headersInit = buildHeadersInit(options.headers);
    const serverUrl = new URL(key);
    const transport =
      options.transport === "sse"
        ? new SSEClientTransport(serverUrl, {
            authProvider: provider,
            ...(headersInit ? { requestInit: { headers: headersInit } } : {}),
          })
        : new StreamableHTTPClientTransport(serverUrl, {
            authProvider: provider,
            ...(headersInit ? { requestInit: { headers: headersInit } } : {}),
          });
    const client = new Client({ name: "sololab-oauth", version: "1.0.0" });

    let cancelled = false;
    let cancelReason = mt("oauth.cancelled");
    const cancelEntry: PendingAuthorization = {
      cancel: (reason?: string) => {
        cancelled = true;
        if (reason) cancelReason = reason;
        callbackServer.abort(new Error(cancelReason));
      },
    };
    this.#pending.set(key, cancelEntry);

    try {
      try {
        await client.connect(transport);
        // 服务端不需要 OAuth 就能连上，直接结束
        return;
      } catch (error) {
        if (browserOpenError) {
          throw new Error(
            mt("oauth.openBrowserFailed", {
              detail:
                browserOpenError instanceof Error
                  ? browserOpenError.message
                  : String(browserOpenError),
            }),
          );
        }
        if (!(error instanceof UnauthorizedError) || !openedBrowser) {
          throw error;
        }
      }

      if (cancelled) {
        throw new Error(cancelReason);
      }

      const code = await callbackServer.waitForCode(expectedState, this.#authTimeoutMs);
      await transport.finishAuth(code);
    } finally {
      if (this.#pending.get(key) === cancelEntry) {
        this.#pending.delete(key);
      }
      await callbackServer.close();
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
    }
  }

  /** 取消正在等待中的浏览器授权回调。传 url 只取消对应服务，不传则取消全部。 */
  cancel(rawUrl?: string): void {
    if (rawUrl) {
      let key: string;
      try {
        key = normalizeOAuthServerKey(rawUrl);
      } catch {
        return;
      }
      const entry = this.#pending.get(key);
      if (entry) {
        this.#pending.delete(key);
        entry.cancel(mt("oauth.cancelled"));
      }
      return;
    }
    for (const [key, entry] of this.#pending) {
      this.#pending.delete(key);
      entry.cancel(mt("oauth.cancelled"));
    }
  }

  /** 清除某个远程 MCP 保存的全部 OAuth 凭证与动态客户端信息。 */
  async revoke(rawUrl: string): Promise<void> {
    const key = normalizeOAuthServerKey(rawUrl);
    this.cancel(key);
    await this.#mutateStore((store) => {
      delete store.records[key];
    });
  }

  #toStatus(record: StoredOAuthRecord | undefined): McpOAuthStatus | undefined {
    if (!record?.tokens?.access_token) return undefined;
    return {
      authorized: true,
      ...(typeof record.expiresAt === "number"
        ? { expiresAt: new Date(record.expiresAt).toISOString() }
        : {}),
      ...(record.tokens.scope ? { scope: record.tokens.scope } : {}),
    };
  }

  async #prepareForInteractiveAuth(key: string, redirectUrl: string): Promise<void> {
    await this.#mutateStore((store) => {
      const existing = store.records[key];
      if (!existing) return;
      const next: StoredOAuthRecord = {
        ...existing,
        tokens: undefined,
        expiresAt: undefined,
        updatedAt: new Date().toISOString(),
      };
      const redirectUris =
        existing.clientInformation && "redirect_uris" in existing.clientInformation
          ? existing.clientInformation.redirect_uris
          : undefined;
      if (!Array.isArray(redirectUris) || !redirectUris.includes(redirectUrl)) {
        next.clientInformation = undefined;
      }
      store.records[key] = next;
    });
  }

  async #saveTokens(key: string, tokens: OAuthTokens): Promise<void> {
    const expiresAt =
      typeof tokens.expires_in === "number" && Number.isFinite(tokens.expires_in)
        ? Date.now() + tokens.expires_in * 1000
        : undefined;
    await this.#patchRecord(key, (record) => ({
      ...record,
      tokens,
      ...(expiresAt !== undefined ? { expiresAt } : { expiresAt: undefined }),
    }));
  }

  async #invalidate(
    key: string,
    scope: "all" | "client" | "tokens" | "verifier" | "discovery",
  ): Promise<void> {
    if (scope === "verifier") return;
    await this.#mutateStore((store) => {
      if (scope === "all") {
        delete store.records[key];
        return;
      }
      const existing = store.records[key];
      if (!existing) return;
      if (scope === "client") {
        existing.clientInformation = undefined;
      } else if (scope === "tokens") {
        existing.tokens = undefined;
        existing.expiresAt = undefined;
      } else if (scope === "discovery") {
        existing.discoveryState = undefined;
      }
      existing.updatedAt = new Date().toISOString();
    });
  }

  async #getRecord(key: string): Promise<StoredOAuthRecord | undefined> {
    const store = await this.#readStore();
    return store.records[key];
  }

  async #patchRecord(
    key: string,
    updater: (current: StoredOAuthRecord) => StoredOAuthRecord,
  ): Promise<void> {
    await this.#mutateStore((store) => {
      const current: StoredOAuthRecord = store.records[key] ?? {
        updatedAt: new Date().toISOString(),
      };
      store.records[key] = {
        ...updater(current),
        updatedAt: new Date().toISOString(),
      };
    });
  }

  async #startCallbackServer(): Promise<{
    redirectUrl: string;
    waitForCode: (expectedState: string, timeoutMs: number) => Promise<string>;
    abort: (error: Error) => void;
    close: () => Promise<void>;
  }> {
    let settled = false;
    let resolveCode!: (code: string) => void;
    let rejectCode!: (error: Error) => void;
    let expectedStateRef = "";
    let timer: ReturnType<typeof setTimeout> | undefined;

    const codePromise = new Promise<string>((resolve, reject) => {
      resolveCode = resolve;
      rejectCode = reject;
    });
    // 防止在 waitForCode 被 await 前取消导致未捕获拒绝
    codePromise.catch(() => {});

    const finishSuccess = (code: string) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolveCode(code);
    };

    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      rejectCode(error);
    };

    const handleRequest = (req: IncomingMessage, res: ServerResponse) => {
      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (requestUrl.pathname !== CALLBACK_PATH) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const oauthError = requestUrl.searchParams.get("error");
      if (oauthError) {
        const description = requestUrl.searchParams.get("error_description") ?? oauthError;
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          renderCallbackHtml({
            title: mt("oauth.deniedTitle"),
            message: mt("oauth.deniedBody", { description }),
            ok: false,
          }),
        );
        finishError(new Error(mt("oauth.deniedError", { description })));
        return;
      }

      const code = requestUrl.searchParams.get("code");
      const state = requestUrl.searchParams.get("state");

      if (!code) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          renderCallbackHtml({
            title: mt("oauth.missingCodeTitle"),
            message: mt("oauth.missingCodeBody"),
            ok: false,
          }),
        );
        finishError(new Error(mt("oauth.missingCodeError")));
        return;
      }

      if (expectedStateRef && state !== expectedStateRef) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          renderCallbackHtml({
            title: mt("oauth.stateMismatchTitle"),
            message: mt("oauth.stateMismatchBody"),
            ok: false,
          }),
        );
        finishError(new Error(mt("oauth.stateMismatchError")));
        return;
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        renderCallbackHtml({
          title: mt("oauth.successTitle"),
          message: mt("oauth.successBody"),
          ok: true,
        }),
      );
      finishSuccess(code);
    };

    const server: Server = createServer(handleRequest);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });

    const address = server.address() as AddressInfo;
    const redirectUrl = `http://127.0.0.1:${address.port}${CALLBACK_PATH}`;

    return {
      redirectUrl,
      waitForCode: (expectedState: string, timeoutMs: number) => {
        expectedStateRef = expectedState;
        if (!settled) {
          timer = setTimeout(() => {
            finishError(new Error(mt("oauth.timeout")));
          }, timeoutMs);
        }
        return codePromise;
      },
      abort: (error: Error) => {
        finishError(error);
      },
      close: async () => {
        if (timer) clearTimeout(timer);
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      },
    };
  }

  async #readStore(): Promise<PersistedOAuthStore> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.#file, "utf8"));
      const parsed = storedStoreSchema.safeParse(raw);
      if (!parsed.success) return { records: {} };
      return {
        records: (parsed.data.records ?? {}) as Record<string, StoredOAuthRecord>,
      };
    } catch {
      return { records: {} };
    }
  }

  async #mutateStore(mutate: (store: PersistedOAuthStore) => void): Promise<void> {
    const run = this.#writes.then(async () => {
      const store = await this.#readStore();
      mutate(store);
      await mkdir(dirname(this.#file), { recursive: true });
      const temp = `${this.#file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(store, null, 2), { mode: 0o600 });
      await rename(temp, this.#file);
    });
    this.#writes = run.catch(() => {});
    await run;
  }
}
