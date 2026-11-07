import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export function oauthFixture(origin: string) {
  const clients = new Map<string, string>();
  const codes = new Map<string, { client: string; redirect: string; challenge: string }>();
  const tokens = new Map<string, boolean>();
  const refreshTokens = new Map<string, string>();
  const counts = { registrations: 0, exchanges: 0, refreshes: 0, rejected: 0 };
  const error = (status: number, name: string) => Response.json({ error: name }, { status });

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
      return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin] });
    }
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return Response.json({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        registration_endpoint: `${origin}/register`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
    }
    if (url.pathname === "/register" && request.method === "POST") {
      const body = (await request.json()) as { redirect_uris?: string[] };
      const redirect = body.redirect_uris?.[0];
      if (!redirect) return error(400, "invalid_redirect_uri");
      const client = randomUUID();
      clients.set(client, redirect);
      counts.registrations++;
      return Response.json(
        { ...body, client_id: client, token_endpoint_auth_method: "none" },
        { status: 201 },
      );
    }
    if (url.pathname === "/authorize") {
      const params = url.searchParams;
      const client = params.get("client_id") ?? "";
      const redirect = params.get("redirect_uri") ?? "";
      const challenge = params.get("code_challenge") ?? "";
      const state = params.get("state") ?? "";
      if (
        !state ||
        !challenge ||
        params.get("code_challenge_method") !== "S256" ||
        clients.get(client) !== redirect
      )
        return error(400, "invalid_request");
      const code = randomUUID();
      codes.set(code, { client, redirect, challenge });
      const callback = new URL(redirect);
      callback.searchParams.set("state", state);
      callback.searchParams.set("code", code);
      callback.searchParams.set("iss", origin);
      return new Response(null, { status: 302, headers: { Location: callback.href } });
    }
    if (url.pathname === "/token" && request.method === "POST") {
      const params = new URLSearchParams(await request.text());
      const client = params.get("client_id") ?? "";
      const refreshed = params.get("grant_type") === "refresh_token";
      if (refreshed) {
        const refresh = params.get("refresh_token") ?? "";
        if (refreshTokens.get(refresh) !== client) return error(400, "invalid_grant");
        refreshTokens.delete(refresh);
        counts.refreshes++;
      } else {
        const code = params.get("code") ?? "";
        const saved = codes.get(code);
        const challenge = createHash("sha256")
          .update(params.get("code_verifier") ?? "")
          .digest("base64url");
        if (
          !saved ||
          saved.client !== client ||
          saved.redirect !== params.get("redirect_uri") ||
          saved.challenge !== challenge
        )
          return error(400, "invalid_grant");
        codes.delete(code);
        counts.exchanges++;
      }
      const access = randomUUID();
      const refresh = randomUUID();
      tokens.set(access, refreshed);
      refreshTokens.set(refresh, client);
      return Response.json({
        token_type: "Bearer",
        access_token: access,
        refresh_token: refresh,
        expires_in: 3600,
      });
    }
    if (url.pathname === "/metrics") return Response.json(counts);
    if (url.pathname !== "/mcp") return error(404, "not_found");
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!tokens.has(token)) return error(401, "invalid_token");
    if (request.method === "DELETE") return new Response(null, { status: 204 });
    if (request.method !== "POST") return error(405, "method_not_allowed");
    const msg = (await request.json()) as { id?: number | string; method: string };
    if (msg.id === undefined) return new Response(null, { status: 202 });
    if (msg.method === "tools/list" && !tokens.get(token)) {
      tokens.delete(token);
      counts.rejected++;
      return error(401, "invalid_token");
    }
    const result =
      msg.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "OAuth fixture", version: "1" },
          }
        : msg.method === "tools/list"
          ? {
              tools: [
                {
                  name: "oauth_check",
                  description: "Verify OAuth",
                  inputSchema: { type: "object" },
                },
              ],
            }
          : msg.method === "tools/call"
            ? { content: [{ type: "text", text: "OAuth fixture OK" }] }
            : null;
    return Response.json(
      result
        ? { jsonrpc: "2.0", id: msg.id, result }
        : { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } },
    );
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = 8897;
  const origin = `http://127.0.0.1:${port}`;
  const handle = oauthFixture(origin);
  createServer(async (req, res) => {
    try {
      const parts: Buffer[] = [];
      for await (const chunk of req) parts.push(Buffer.from(chunk));
      const response = await handle(
        new Request(origin + req.url, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: parts.length ? Buffer.concat(parts) : undefined,
        }),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500).end();
    }
  }).listen(port, "127.0.0.1", () => console.log(`OAuth fixture: ${origin}/mcp`));
}
