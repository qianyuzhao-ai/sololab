export const MCP_OAUTH_CALLBACK = "/api/mcp/oauth/callback";
const STATE_TTL = 10 * 60_000;

export function newOAuthState() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

export async function saveOAuthState(
  db: D1Database,
  state: string,
  user: string,
  connection: string,
) {
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM mcp_oauth_states WHERE expires_at <= ?").bind(now),
    db
      .prepare("INSERT INTO mcp_oauth_states VALUES (?, ?, ?, ?)")
      .bind(state, user, connection, now + STATE_TTL),
  ]);
}

export async function takeOAuthState(db: D1Database, state: string) {
  if (!/^[0-9a-f]{64}$/.test(state)) return null;
  return db
    .prepare(
      "DELETE FROM mcp_oauth_states WHERE state = ? AND expires_at > ? RETURNING user_id, connection_id",
    )
    .bind(state, Date.now())
    .first<{ user_id: string; connection_id: string }>();
}
