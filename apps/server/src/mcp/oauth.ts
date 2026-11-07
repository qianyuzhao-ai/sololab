import {
  auth,
  type OAuthAuthorizationServerInformation,
  type OAuthClientInformation,
  type OAuthClientProvider,
  type OAuthTokens,
} from "@ai-sdk/mcp";
import type { McpAuth } from "@sololab/protocol";
import { limitMcpResponse, McpFailure } from "./security.ts";
import { normalizeMcpUrl } from "./url.ts";

export type OAuthConfig = Extract<McpAuth, { type: "oauth" }>;
export interface OAuthData {
  redirectUri: string;
  client?: OAuthClientInformation;
  authorizationServer?: OAuthAuthorizationServerInformation;
  verifier?: string;
  tokens?: OAuthTokens;
  expiresAt?: number | null;
}

export const REAUTHORIZE = "这个 MCP 需要重新授权";
export const AUTHORIZE_FIRST = "请先授权这个 MCP";

export async function runOAuth(input: {
  url: string;
  config: OAuthConfig;
  data: OAuthData;
  state?: string;
  code?: string;
  issuer?: string;
  local: boolean;
  fetch?: typeof fetch;
}) {
  const { data, config, url } = input;
  let authorizationUrl: string | undefined;
  let savedTokens = false;
  const client =
    data.client ??
    (config.clientId
      ? {
          client_id: config.clientId,
          client_secret: config.clientSecret,
          issuer: config.issuer,
        }
      : undefined);

  // OAuth 的资源和授权服务器可以分属不同域名，但每一跳都要重新校验。
  const validate = (target: string | URL) => {
    const endpoint = new URL(normalizeMcpUrl(String(target), input.local));
    if (
      ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname) &&
      endpoint.origin !== new URL(url).origin
    ) {
      throw new McpFailure("OAuth 地址不能跳到其他本机服务");
    }
    return endpoint;
  };
  const deadline = AbortSignal.timeout(15_000);
  const fetchFn: typeof fetch = async (resource, init) => {
    validate(resource instanceof Request ? resource.url : String(resource));
    const response = await (input.fetch ?? fetch)(resource, {
      ...init,
      redirect: "manual",
      signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new McpFailure("OAuth 请求不允许重定向");
    }
    return limitMcpResponse(response, 256 * 1024);
  };

  const provider: OAuthClientProvider = {
    redirectUrl: data.redirectUri,
    clientMetadata: {
      client_name: "SoloLab",
      redirect_uris: [data.redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: config.clientSecret ? "client_secret_post" : "none",
    },
    clientInformation: () => data.client ?? client,
    saveClientInformation: (value) => {
      data.client = value;
    },
    authorizationServerInformation: () => data.authorizationServer,
    saveAuthorizationServerInformation: (value) => {
      data.authorizationServer = value;
    },
    validateAuthorizationServerURL: (_resource, server) => {
      validate(server);
    },
    tokens: () => data.tokens,
    saveTokens: (value) => {
      if (value.token_type.toLowerCase() !== "bearer" || !/^[^\s]+$/.test(value.access_token)) {
        throw new McpFailure("授权服务器未返回有效的 Bearer Token");
      }
      data.tokens = value;
      data.expiresAt = value.expires_in === undefined ? null : Date.now() + value.expires_in * 1000;
      savedTokens = true;
    },
    state: () => input.state ?? "",
    storedState: () => input.state,
    saveCodeVerifier: (value) => {
      data.verifier = value;
    },
    codeVerifier: () => {
      if (!data.verifier) throw new McpFailure("OAuth 授权已失效");
      return data.verifier;
    },
    redirectToAuthorization: (value) => {
      authorizationUrl = validate(value).href;
    },
  };
  try {
    const result = await auth(provider, {
      serverUrl: url,
      authorizationCode: input.code,
      callbackState: input.state,
      callbackIssuer: input.issuer,
      fetchFn,
    });
    if (result === "REDIRECT" && authorizationUrl) {
      data.client ??= client;
      return { authorizationUrl };
    }
    if (result === "AUTHORIZED" && savedTokens && data.tokens?.access_token) {
      delete data.verifier;
      return { authorized: true as const };
    }
  } catch (error) {
    if (error instanceof McpFailure) throw error;
    if (
      error instanceof Error &&
      /registration.*(not|support)|does not support.*registration/i.test(error.message)
    ) {
      throw new McpFailure("服务不支持自动注册，请在连接设置填写 Client ID");
    }
    throw new McpFailure("OAuth 授权失败，请检查服务地址和客户端配置");
  }
  throw new McpFailure(REAUTHORIZE);
}
