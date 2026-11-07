CREATE TABLE mcp_oauth_states (
  state TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX mcp_oauth_states_expiry ON mcp_oauth_states(expires_at);
