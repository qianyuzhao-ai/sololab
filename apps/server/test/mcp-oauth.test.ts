import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { oauthFixture } from "../scripts/mcp-oauth-fixture.ts";
import { importMasterKey } from "../src/crypto/envelope.ts";
import { openMcp } from "../src/mcp/client.ts";
import { type OAuthData, runOAuth } from "../src/mcp/oauth.ts";
import { newOAuthState, saveOAuthState, takeOAuthState } from "../src/mcp/oauth-state.ts";
import { guardedFetch } from "../src/mcp/security.ts";
import { McpStore } from "../src/mcp/store.ts";
import type { Sql } from "../src/providers/store.ts";

const origin = "http://127.0.0.1:8897";
const url = `${origin}/mcp`;
const redirectUri = "http://localhost:5173/api/mcp/oauth/callback";
const config = { type: "oauth" as const };

it("用 SDK 发现元数据、注册、验证 PKCE，MCP 收到 401 后刷新并重试", async () => {
  const fixture = oauthFixture(origin);
  const fetchImpl: typeof fetch = async (request, init) => fixture(new Request(request, init));
  const data: OAuthData = { redirectUri };
  const input = { url, config, data, local: true, fetch: fetchImpl };
  const state = newOAuthState();
  const start = await runOAuth({ ...input, state });
  expect(start.authorizationUrl).toBeDefined();
  const authorization = new URL(start.authorizationUrl ?? "");
  expect(authorization.searchParams.get("state")).toBe(state);
  expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
  const redirect = await fixture(new Request(authorization));
  const callback = new URL(redirect.headers.get("location") ?? "");
  const code = callback.searchParams.get("code") ?? "";
  await expect(runOAuth({ ...input, state, code, issuer: origin })).resolves.toEqual({
    authorized: true,
  });
  expect(data.verifier).toBeUndefined();

  const db = new DatabaseSync(":memory:");
  const sql = ((parts: TemplateStringsArray, ...values: unknown[]) =>
    db.prepare(parts.join("?")).all(...(values as never[]))) as Sql;
  const key = await importMasterKey(btoa("x".repeat(32)));
  const store = new McpStore(sql, async () => key, true);
  const view = await store.create({
    name: "OAuth fixture",
    url,
    transport: "http",
    enabled: true,
    auth: config,
  });
  expect(await store.saveOAuthPending(view.id, view.version, state, data)).toBe(true);
  expect(await store.finishOAuth(view.id, view.version, state, data)).toBe(true);
  expect(await store.finishOAuth(view.id, view.version, state, data)).toBe(false);
  const target = await store.target(view.id);
  if (!target) throw new Error("找不到测试连接");
  expect(target.view.version).toBe(view.version + 1);
  const oldToken = data.tokens?.access_token ?? "";
  expect(oldToken).not.toBe("");
  expect(JSON.stringify(target)).not.toContain(oldToken);
  expect(JSON.stringify(sql`SELECT * FROM mcp_connections`)).not.toContain(oldToken);
  const session = await openMcp(target, {
    local: true,
    fetch: fetchImpl,
    oauthToken: async (rejected) => {
      if (rejected) {
        expect(rejected).toBe(oldToken);
        expect((await runOAuth(input)).authorized).toBe(true);
      }
      return { token: data.tokens?.access_token ?? "" };
    },
  });
  try {
    expect(session.catalog.map((tool) => tool.name)).toEqual(["oauth_check"]);
    const execute = Object.values(session.tools)[0]?.execute;
    expect(await execute?.({}, { toolCallId: "t", messages: [], context: {} })).toMatchObject({
      content: [{ type: "text", text: "OAuth fixture OK" }],
    });
    expect(await (await fixture(new Request(`${origin}/metrics`))).json()).toEqual({
      registrations: 1,
      exchanges: 1,
      refreshes: 1,
      rejected: 1,
    });
  } finally {
    await session.close();
  }
});

it("D1 state 绑定账号和连接，过期和重复消费均失败", async () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(new URL("../migrations/0002_mcp_oauth_states.sql", import.meta.url), "utf8"),
  );
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: (string | number)[]) => ({
        first: async () => sqlite.prepare(sql).get(...values) ?? null,
        run: async () => sqlite.prepare(sql).run(...values),
      }),
    }),
    batch: async (statements: { run: () => Promise<unknown> }[]) =>
      Promise.all(statements.map((s) => s.run())),
  } as unknown as D1Database;
  const active = newOAuthState();
  const expired = newOAuthState();
  expect(active).toMatch(/^[a-f0-9]{64}$/);
  expect(active).not.toBe(expired);
  await saveOAuthState(db, active, "account", "connection");
  sqlite
    .prepare("INSERT INTO mcp_oauth_states VALUES (?, ?, ?, ?)")
    .run(expired, "account", "connection", Date.now() - 1);
  expect(await takeOAuthState(db, expired)).toBeNull();
  expect(await takeOAuthState(db, "invalid")).toBeNull();
  const responses = await Promise.all([takeOAuthState(db, active), takeOAuthState(db, active)]);
  expect(responses).toEqual([{ user_id: "account", connection_id: "connection" }, null]);
});

it("刷新后的凭证也被 401 拒绝时，标记需要重新授权且不再发送请求", async () => {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (_request, init) => {
    calls.push(new Headers(init?.headers).get("authorization") ?? "");
    return new Response(null, { status: 401 });
  };
  const attempts: [string | undefined, boolean | undefined][] = [];
  const send = guardedFetch(url, config, new AbortController().signal, true, fetchImpl, {
    seen: new Set(),
    token: async (rejected, final) => {
      attempts.push([rejected, final]);
      if (final) return { error: "这个 MCP 需要重新授权" };
      return { token: rejected ? "new-token" : "old-token" };
    },
  });
  await expect(send(url)).rejects.toThrow("需要重新授权");
  expect(calls).toEqual(["Bearer old-token", "Bearer new-token"]);
  expect(attempts).toEqual([
    [undefined, undefined],
    ["old-token", undefined],
    ["new-token", true],
  ]);
});
