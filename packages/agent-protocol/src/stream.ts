/**
 * 传输桥接工具：把按行收发的 LineTransport 转成 `@agentclientprotocol/sdk` 使用的 Stream，
 * 并提供本机回环地址绕过代理（NO_PROXY）的环境变量辅助函数。
 */
import { ndJsonStream } from "@agentclientprotocol/sdk/unstable";
import type { AnyMessage, LineTransport, Stream } from "./types.ts";

export { ndJsonStream };

/** 本机回环地址，连本机 MCP（如 sololab_notes）时不能走系统代理。 */
export const LOOPBACK_NO_PROXY_HOSTS = ["127.0.0.1", "localhost", "::1"] as const;

/**
 * 把本机回环地址合进环境变量的 NO_PROXY / no_proxy，保留用户原本的配置。
 * Mac 开系统代理时，不加这个会导致 ACP Agent 连本机 HTTP MCP 超时。
 */
export function withLoopbackNoProxy(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const existing = (env.NO_PROXY ?? env.no_proxy ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
  const merged = [...new Set([...existing, ...LOOPBACK_NO_PROXY_HOSTS])].join(",");
  return {
    ...env,
    NO_PROXY: merged,
    no_proxy: merged,
  };
}

export type LineTransportStreamOptions = {
  /** 收到非 JSON 或非对象行时的回调，排查协议脏输出用。 */
  onProtocolError?: (error: Error, raw: string) => void;
};

/**
 * 把 LineTransport 包装成 ACP SDK 的双向 Stream（ReadableStream / WritableStream）。
 * - 每条入站行解析成 JSON 对象再交给 SDK；空行跳过，脏行回调 onProtocolError 不炸流；
 * - 底层关闭时平滑结束 readable，让 SDK 感知断连并 reject 在途请求。
 */
export function lineTransportToStream(
  transport: LineTransport,
  options: LineTransportStreamOptions = {},
): Stream {
  const onProtocolError = options.onProtocolError ?? (() => {});
  let closed = false;
  let unsubMessage: (() => void) | undefined;
  let unsubClose: (() => void) | undefined;

  const cleanup = () => {
    unsubMessage?.();
    unsubClose?.();
    unsubMessage = undefined;
    unsubClose = undefined;
  };

  const readable = new ReadableStream<AnyMessage>({
    start(controller) {
      unsubMessage = transport.onMessage((raw) => {
        if (closed) return;
        const trimmed = raw.trim();
        if (!trimmed) return;
        try {
          const parsed: unknown = JSON.parse(trimmed);
          if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
            throw new Error("ACP 消息必须是 JSON 对象");
          }
          controller.enqueue(parsed as AnyMessage);
        } catch (error) {
          onProtocolError(error instanceof Error ? error : new Error(String(error)), raw);
        }
      });
      unsubClose = transport.onClose(() => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          controller.close();
        } catch {
          // 流已关或已报错时忽略。
        }
      });
    },
    cancel() {
      closed = true;
      cleanup();
      transport.close();
    },
  });

  const writable = new WritableStream<AnyMessage>({
    async write(message) {
      await transport.send(JSON.stringify(message));
    },
    close() {
      closed = true;
      cleanup();
      transport.close();
    },
    abort() {
      closed = true;
      cleanup();
      transport.close();
    },
  });

  return { readable, writable };
}
