import type { z } from "zod";
import { ClientMessage, ServerMessage } from "./messages.ts";

/**
 * 解码结果。
 * - ok: 解析成功
 * - unknown_type: JSON 没问题，但 type 是我们不认识的。
 *   通常是对方版本更新、多了新消息类型。收到的一方应该忽略它，而不是报错。
 * - invalid: 不是合法 JSON，或者字段对不上。
 */
export type DecodeResult<T> =
  | { ok: true; message: T }
  | { ok: false; reason: "unknown_type"; type: string }
  | { ok: false; reason: "invalid"; error: string };

function decode<T extends { type: string }>(
  schema: z.ZodType<T>,
  knownTypes: ReadonlySet<string>,
  raw: string,
): DecodeResult<T> {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "invalid", error: "not valid JSON" };
  }

  const type = typeof data === "object" && data !== null && "type" in data ? data.type : undefined;
  if (typeof type === "string" && !knownTypes.has(type)) {
    return { ok: false, reason: "unknown_type", type };
  }

  const result = schema.safeParse(data);
  if (!result.success) {
    return { ok: false, reason: "invalid", error: result.error.message };
  }
  return { ok: true, message: result.data };
}

const clientTypes: ReadonlySet<string> = new Set(
  ClientMessage.options.map((o) => o.shape.type.value),
);
const serverTypes: ReadonlySet<string> = new Set(
  ServerMessage.options.map((o) => o.shape.type.value),
);

/** 服务端用：解析客户端发来的一条消息。 */
export function decodeClientMessage(raw: string): DecodeResult<ClientMessage> {
  return decode(ClientMessage, clientTypes, raw);
}

/** 客户端用：解析服务端发来的一条消息。 */
export function decodeServerMessage(raw: string): DecodeResult<ServerMessage> {
  return decode(ServerMessage, serverTypes, raw);
}

/** 把消息编码成要发出去的字符串。 */
export function encodeMessage(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}
