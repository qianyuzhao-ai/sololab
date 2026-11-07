import type { McpAuth } from "@sololab/protocol";
import { normalizeMcpUrl } from "./url.ts";

export class McpFailure extends Error {}
export type OAuthTokenLoader = (
  rejected?: string,
  final?: boolean,
) => Promise<{ token: string } | { error: string }>;
export function authHeaders(auth: McpAuth): Record<string, string> {
  return auth.type === "none" || auth.type === "oauth"
    ? {}
    : auth.type === "bearer"
      ? { authorization: `Bearer ${auth.token}` }
      : Object.fromEntries(auth.headers.map((h) => [h.name, h.value]));
}
export function redact(text: string, auth: McpAuth, tokens: Iterable<string> = []): string {
  const values =
    auth.type === "none" || auth.type === "oauth"
      ? []
      : auth.type === "bearer"
        ? [auth.token]
        : auth.headers.flatMap((h) => [
            h.value,
            ...(/^Bearer\s+/i.test(h.value) ? [h.value.replace(/^Bearer\s+/i, "")] : []),
          ]);
  for (const value of [...values, ...tokens])
    for (const form of new Set([
      value,
      encodeURIComponent(value),
      JSON.stringify(value).slice(1, -1),
    ]))
      if (form) text = text.split(form).join("[凭证已隐藏]");
  return text;
}
export function mcpError(error: unknown, aborted = false): string {
  if (aborted) return "MCP 操作已停止";
  if (error instanceof McpFailure) return error.message;
  if (error instanceof Error && /timeout|timed out/i.test(error.message))
    return "MCP 请求超时，操作结果可能未知，请先核对远端状态";
  return "MCP 连接或响应异常，请检查地址、传输方式和认证配置";
}

export function redactValue<T extends object>(
  value: T,
  auth: McpAuth,
  tokens?: Iterable<string>,
): T {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === "string" ? redact(item, auth, tokens) : item,
    ),
  );
}

export function withSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

export function guardedFetch(
  url: string,
  auth: McpAuth,
  signal: AbortSignal,
  local = false,
  fetchImpl: typeof fetch = fetch,
  oauth?: { token: OAuthTokenLoader; seen: Set<string> },
): typeof fetch {
  const origin = new URL(normalizeMcpUrl(url, local)).origin;
  return async (input, init) => {
    const target = input instanceof Request ? input.url : String(input);
    if (new URL(normalizeMcpUrl(target, local)).origin !== origin)
      throw new McpFailure("MCP 请求被拒绝：后续地址必须与连接地址同源");
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    for (const [name, value] of Object.entries(authHeaders(auth))) headers.set(name, value);
    const signals = [signal, ...(init?.signal ? [init.signal] : [])];
    const requestSignal = AbortSignal.any(signals);
    const send = () =>
      fetchImpl(input, {
        ...init,
        headers: new Headers(headers),
        signal: requestSignal,
        redirect: "manual",
      });
    const loadToken = async (rejected?: string) => {
      if (!oauth) throw new McpFailure("请先授权这个 MCP");
      requestSignal.throwIfAborted();
      const result = await withSignal(oauth.token(rejected), requestSignal);
      if ("error" in result) throw new McpFailure(result.error);
      oauth.seen.add(result.token);
      headers.set("authorization", `Bearer ${result.token}`);
      return result.token;
    };
    const token = auth.type === "oauth" ? await loadToken() : undefined;
    let response = await send();
    if (token && response.status === 401) {
      await response.body?.cancel();
      const refreshed = await loadToken(token);
      response = await send();
      if (response.status === 401 && oauth) {
        await response.body?.cancel();
        await withSignal(oauth.token(refreshed, true), requestSignal);
        throw new McpFailure("这个 MCP 需要重新授权");
      }
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new McpFailure("MCP 认证失败：凭证不正确、已过期或权限不足");
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new McpFailure("MCP 不允许重定向，请填写最终服务地址");
    }
    const streaming = (response.headers.get("content-type") ?? "").includes("text/event-stream");
    return limitMcpResponse(response, (streaming ? 8 : 2) * 1024 * 1024);
  };
}

export function limitMcpResponse(response: Response, max: number): Response {
  if (!response.body) return response;
  let size = 0;
  const limited = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > max) {
          controller.error(new McpFailure("MCP 响应过大，请缩小请求范围"));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(limited, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
