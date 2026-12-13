import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACP_AUTH_REQUIRED_CODE,
  AcpClient,
  AgentDisconnectedError,
  AgentRpcError,
  deserializeAgentError,
  isAuthRequiredError,
  type LineTransport,
  PROTOCOL_VERSION,
  RequestError,
  type SessionNotification,
  serializeAgentError,
  withLoopbackNoProxy,
} from "../src/index.ts";
import { spawnAcpServer } from "../src/node-transport.ts";

/** 内存双工 LineTransport，用于快速单测。 */
function createMemoryPair(): {
  clientTransport: LineTransport;
  serverSend: (message: object | string) => void;
  serverClose: (reason?: string) => void;
  onServerReceive: (listener: (message: Record<string, unknown>) => void) => void;
} {
  const clientMessages = new Set<(line: string) => void>();
  const clientCloses = new Set<(reason: string) => void>();
  const serverReceivers = new Set<(message: Record<string, unknown>) => void>();
  let closed = false;

  const clientTransport: LineTransport = {
    send(line) {
      if (closed) throw new Error("transport closed");
      const parsed = JSON.parse(line) as Record<string, unknown>;
      queueMicrotask(() => {
        for (const listener of serverReceivers) listener(parsed);
      });
    },
    onMessage(listener) {
      clientMessages.add(listener);
      return () => clientMessages.delete(listener);
    },
    onClose(listener) {
      clientCloses.add(listener);
      return () => clientCloses.delete(listener);
    },
    close() {
      if (closed) return;
      closed = true;
      for (const listener of clientCloses) listener("transport closed");
    },
  };

  return {
    clientTransport,
    serverSend(message) {
      if (closed) return;
      const line = typeof message === "string" ? message : JSON.stringify(message);
      for (const listener of clientMessages) listener(line);
    },
    serverClose(reason = "server closed") {
      if (closed) return;
      closed = true;
      for (const listener of clientCloses) listener(reason);
    },
    onServerReceive(listener) {
      serverReceivers.add(listener);
    },
  };
}

describe("AcpClient", () => {
  it("覆盖完整 ACP 会话生命周期 RPC、流式更新与权限审批", async () => {
    const pair = createMemoryPair();
    const receivedMethods: string[] = [];
    let cancelReceived = false;

    pair.onServerReceive((msg) => {
      const method = msg.method as string | undefined;
      if (method) receivedMethods.push(method);

      if (method === "initialize") {
        pair.serverSend({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            agentInfo: { name: "FakeACP", version: "1.0.0" },
            agentCapabilities: {
              loadSession: true,
              sessionCapabilities: { list: {}, fork: {}, close: {}, delete: {} },
            },
          },
        });
        return;
      }

      if (method === "session/new") {
        pair.serverSend({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            sessionId: "sess-1",
            configOptions: [
              {
                type: "select",
                id: "model",
                name: "Model",
                category: "model",
                currentValue: "gemini-4-neon",
                options: [{ value: "gemini-4-neon", name: "Gemini 4 Neon" }],
              },
            ],
          },
        });
        return;
      }

      if (method === "session/list") {
        pair.serverSend({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            sessions: [{ sessionId: "sess-1", cwd: "/repo", title: "测试会话" }],
          },
        });
        return;
      }

      if (method === "session/load") {
        pair.serverSend({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "sess-1",
            update: {
              sessionUpdate: "user_message_chunk",
              content: { type: "text", text: "历史提问" },
            },
          },
        });
        pair.serverSend({
          jsonrpc: "2.0",
          id: msg.id,
          result: { configOptions: [] },
        });
        return;
      }

      if (method === "session/fork") {
        pair.serverSend({
          jsonrpc: "2.0",
          id: msg.id,
          result: { sessionId: "sess-2" },
        });
        return;
      }

      if (method === "session/set_config_option") {
        pair.serverSend({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            configOptions: [
              {
                type: "select",
                id: "model",
                name: "Model",
                category: "model",
                currentValue: "claude-sonnet-5.5",
                options: [{ value: "claude-sonnet-5.5", name: "Claude Sonnet 5.5" }],
              },
            ],
          },
        });
        return;
      }

      if (method === "session/set_mode") {
        pair.serverSend({ jsonrpc: "2.0", id: msg.id, result: {} });
        return;
      }

      if (method === "session/prompt") {
        // 先推一个工具调用更新 + 一个扩展类型更新，再发起权限审批。
        pair.serverSend({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "sess-1",
            update: {
              sessionUpdate: "agent_thought_chunk",
              content: { type: "text", text: "思考中" },
            },
          },
        });
        pair.serverSend({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "sess-1",
            update: {
              sessionUpdate: "future_custom_update",
              extraField: 42,
            },
          },
        });
        pair.serverSend({
          jsonrpc: "2.0",
          id: "perm-srv-1",
          method: "session/request_permission",
          params: {
            sessionId: "sess-1",
            toolCall: { toolCallId: "tc-1", title: "Run pnpm test", kind: "execute" },
            options: [
              { optionId: "allow_once", name: "允许一次", kind: "allow_once" },
              { optionId: "reject_once", name: "拒绝", kind: "reject_once" },
            ],
          },
        });
        // 等待客户端回复 perm-srv-1 后再结束 prompt。
        pair.onServerReceive((reply) => {
          if (reply.id === "perm-srv-1") {
            pair.serverSend({
              jsonrpc: "2.0",
              method: "session/update",
              params: {
                sessionId: "sess-1",
                update: {
                  sessionUpdate: "agent_message_chunk",
                  content: { type: "text", text: "执行完成" },
                },
              },
            });
            pair.serverSend({
              jsonrpc: "2.0",
              id: msg.id,
              result: { stopReason: "end_turn" },
            });
          }
        });
        return;
      }

      if (method === "session/cancel") {
        cancelReceived = true;
        return;
      }

      if (method === "session/close") {
        pair.serverSend({ jsonrpc: "2.0", id: msg.id, result: {} });
        return;
      }

      if (method === "session/delete") {
        pair.serverSend({ jsonrpc: "2.0", id: msg.id, result: {} });
      }
    });

    const protocolErrors: string[] = [];
    const client = AcpClient.fromLineTransport(pair.clientTransport, {
      onProtocolError: (_error, raw) => protocolErrors.push(raw),
    });

    const updates: SessionNotification[] = [];
    client.onSessionUpdate((notification) => updates.push(notification));
    client.onPermissionRequest(async (request) => {
      expect(request.toolCall.toolCallId).toBe("tc-1");
      return { outcome: { outcome: "selected", optionId: "allow_once" } };
    });

    const init = await client.initialize({
      clientInfo: { name: "sololab", version: "0.1.0" },
      clientCapabilities: {},
    });
    expect(init.agentInfo?.name).toBe("FakeACP");

    const created = await client.newSession({ cwd: "/repo", mcpServers: [] });
    expect(created.sessionId).toBe("sess-1");

    const listed = await client.listSessions({ cwd: "/repo" });
    expect(listed.sessions).toHaveLength(1);

    await client.loadSession({ sessionId: "sess-1", cwd: "/repo", mcpServers: [] });
    expect(updates.some((u) => u.update.sessionUpdate === "user_message_chunk")).toBe(true);

    const forked = await client.forkSession({ sessionId: "sess-1", cwd: "/repo" });
    expect(forked.sessionId).toBe("sess-2");

    const cfg = await client.setConfigOption({
      sessionId: "sess-1",
      configId: "model",
      value: "claude-sonnet-5.5",
    });
    expect(cfg.configOptions[0]?.type).toBe("select");

    await client.setMode({ sessionId: "sess-1", modeId: "plan" });

    // 注入一条脏行，确认不会炸流，只触发 onProtocolError。
    pair.serverSend("not-json");
    expect(protocolErrors).toEqual(["not-json"]);

    const promptRes = await client.prompt({
      sessionId: "sess-1",
      prompt: [{ type: "text", text: "跑一下测试" }],
    });
    expect(promptRes.stopReason).toBe("end_turn");
    expect(
      updates.some(
        (u) => (u.update as { sessionUpdate: string }).sessionUpdate === "future_custom_update",
      ),
    ).toBe(true);
    expect(updates.some((u) => u.update.sessionUpdate === "agent_message_chunk")).toBe(true);

    await client.cancel({ sessionId: "sess-1" });
    await new Promise((r) => setTimeout(r, 10));
    expect(cancelReceived).toBe(true);

    await client.closeSession({ sessionId: "sess-1" });
    expect(receivedMethods).toContain("session/close");

    await client.deleteSession({ sessionId: "sess-1" });
    expect(receivedMethods).toContain("session/delete");

    client.close();
    expect(client.closed).toBe(true);
  });

  it("没有注册权限处理器时自动回复 cancelled，不让服务端死等", async () => {
    const pair = createMemoryPair();
    let outcome: unknown;
    pair.onServerReceive((msg) => {
      if (msg.id === "p1" && "result" in msg) {
        outcome = msg.result;
      }
    });

    const client = AcpClient.fromLineTransport(pair.clientTransport);
    pair.serverSend({
      jsonrpc: "2.0",
      id: "p1",
      method: "session/request_permission",
      params: {
        sessionId: "s1",
        toolCall: { toolCallId: "tc-1" },
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      },
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(outcome).toEqual({ outcome: { outcome: "cancelled" } });
    client.close();
  });

  it("服务端返回错误与断连时归一化为 AgentRpcError / AgentDisconnectedError", async () => {
    const pair = createMemoryPair();
    pair.onServerReceive((msg) => {
      if (msg.method === "session/list") {
        pair.serverSend({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: ACP_AUTH_REQUIRED_CODE, message: "请先登录 agy acp --login" },
        });
      }
    });

    const client = AcpClient.fromLineTransport(pair.clientTransport);
    let caught: unknown;
    try {
      await client.listSessions();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AgentRpcError);
    expect(isAuthRequiredError(caught)).toBe(true);
    const roundTripped = deserializeAgentError(serializeAgentError(caught));
    expect(roundTripped).toBeInstanceOf(AgentRpcError);
    expect(isAuthRequiredError(roundTripped)).toBe(true);

    const inflight = client.newSession({ cwd: "/repo", mcpServers: [] });
    pair.serverClose("进程意外退出");
    await expect(inflight).rejects.toBeInstanceOf(AgentDisconnectedError);
  });

  it("serializeAgentError 兼容 RequestError 和普通错误", () => {
    const rpcErr = RequestError.authRequired({ method: "oauth" }, "auth needed");
    const serialized = serializeAgentError(rpcErr);
    expect(serialized.kind).toBe("rpc");
    expect(isAuthRequiredError(deserializeAgentError(serialized))).toBe(true);

    const plain = deserializeAgentError(serializeAgentError(new Error("boom")));
    expect(plain.message).toBe("boom");
  });
});

describe("withLoopbackNoProxy & spawnAcpServer", () => {
  it("合并现有 NO_PROXY 并保留回环地址且不重复", () => {
    const env = withLoopbackNoProxy({ NO_PROXY: "corp.local, 127.0.0.1" });
    expect(env.NO_PROXY).toBe("corp.local,127.0.0.1,localhost,::1");
    expect(env.no_proxy).toBe(env.NO_PROXY);
  });

  it("可通过真实 stdio 子进程完成握手", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-acp-proto-"));
    const script = join(dir, "echo-acp.mjs");
    writeFileSync(
      script,
      `
import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "StdioFake", version: "0.1" },
        _meta: { noProxy: process.env.NO_PROXY },
      },
    }) + "\\n");
  }
});
`,
    );

    const spawned = spawnAcpServer({ bin: process.execPath, args: [script] });
    const client = AcpClient.fromLineTransport(spawned.transport);
    try {
      const res = await client.initialize({
        clientInfo: { name: "test", version: "0" },
        clientCapabilities: {},
      });
      expect(res.agentInfo?.name).toBe("StdioFake");
      expect((res._meta as { noProxy?: string } | undefined)?.noProxy).toContain("127.0.0.1");
    } finally {
      client.close();
      spawned.close();
    }
  });
});
