/**
 * WebSocket 票据：给 App 用的。
 *
 * 浏览器的 WebSocket 没法自己加请求头，Bearer 带不上去。App 先用 Bearer 调
 * POST /api/ws-ticket 换一张票据，再把票据放在 WebSocket 地址的 ticket 参数里。
 *
 * 票据 = 用户 id + 过期时间，用从 BETTER_AUTH_SECRET 派生的密钥做 HMAC 签名。
 * 不存数据库；60 秒就过期，只能用来连 WebSocket，泄露了影响也小。
 */

/** 票据有效期（毫秒）。 */
export const TICKET_TTL_MS = 60_000;

/** 派生密钥用的标签：换了标签，旧票据全部作废。 */
const KEY_LABEL = "sololab-ws-ticket-v1";

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

async function ticketKey(secret: string): Promise<CryptoKey> {
  // 先用总密钥给标签签个名，得到一个只用于票据的子密钥，不直接拿总密钥签票据。
  const root = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const derived = await crypto.subtle.sign("HMAC", root, encoder.encode(KEY_LABEL));
  return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export interface SocketTicket {
  ticket: string;
  expiresAt: number;
}

export async function issueTicket(
  secret: string,
  userId: string,
  now = Date.now(),
): Promise<SocketTicket> {
  const expiresAt = now + TICKET_TTL_MS;
  const payload = base64url(encoder.encode(JSON.stringify({ u: userId, e: expiresAt })));
  const sig = await crypto.subtle.sign("HMAC", await ticketKey(secret), encoder.encode(payload));
  return { ticket: `${payload}.${base64url(new Uint8Array(sig))}`, expiresAt };
}

/** 验签并检查过期。通过返回用户 id，否则返回 null（不区分原因，不给猜的机会）。 */
export async function verifyTicket(
  secret: string,
  ticket: string,
  now = Date.now(),
): Promise<string | null> {
  if (ticket.length > 1024) return null;
  const [payload, sigText, extra] = ticket.split(".");
  if (!payload || !sigText || extra !== undefined) return null;
  const sig = fromBase64url(sigText);
  if (!sig) return null;
  const ok = await crypto.subtle.verify(
    "HMAC",
    await ticketKey(secret),
    sig,
    encoder.encode(payload),
  );
  if (!ok) return null;
  const raw = fromBase64url(payload);
  if (!raw) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(raw)) as { u?: unknown; e?: unknown };
    if (typeof data.u !== "string" || !data.u || typeof data.e !== "number") return null;
    if (data.e <= now) return null;
    return data.u;
  } catch {
    return null;
  }
}
