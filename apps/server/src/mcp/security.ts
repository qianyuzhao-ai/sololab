import type { McpAuth } from "@sololab/protocol";
import { normalizeMcpUrl } from "./url.ts";

export class McpFailure extends Error {}
export function authHeaders(auth: McpAuth): Record<string, string> {
  return auth.type === "none"
    ? {}
    : auth.type === "bearer"
      ? { authorization: `Bearer ${auth.token}` }
      : Object.fromEntries(auth.headers.map((h) => [h.name, h.value]));
}
export function redact(text: string, auth: McpAuth): string {
  const values =
    auth.type === "none"
      ? []
      : auth.type === "bearer"
        ? [auth.token]
        : auth.headers.flatMap((h) => [
            h.value,
            ...(/^Bearer\s+/i.test(h.value) ? [h.value.replace(/^Bearer\s+/i, "")] : []),
          ]);
  for (const value of values)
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

export function redactValue<T extends object>(value: T, auth: McpAuth): T {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === "string" ? redact(item, auth) : item,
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
    const response = await fetchImpl(input, {
      ...init,
      headers,
      signal: AbortSignal.any(signals),
      redirect: "manual",
    });
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new McpFailure(
        "MCP 认证失败：Token 不正确、已过期或权限不足（也可能需要 OAuth，P1 暂不支持）",
      );
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new McpFailure("MCP 不允许重定向，请填写最终服务地址");
    }
    if (!response.body) return response;
    let size = 0;
    const max = (response.headers.get("content-type") ?? "").includes("text/event-stream")
      ? 8 * 1024 * 1024
      : 2 * 1024 * 1024;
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
  };
}
