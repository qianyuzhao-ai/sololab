import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentEvent, PendingPermission } from "@sololab/agent-protocol";
import { parsePairingInput, type RemoteServerFrame } from "@sololab/remote-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { AgentCenter } from "../src/main/agent-center.ts";
import { extractQuickTunnelUrl, isFakeIpAddress } from "../src/main/cloudflared-tunnel.ts";
import type { NotesAISecrets } from "../src/main/notes-ai-keychain.ts";
import { RemoteControlStore } from "../src/main/remote-control-store.ts";
import { RemoteGateway } from "../src/main/remote-gateway.ts";
import { RemoteSessionMirror } from "../src/main/remote-session-mirror.ts";

class MemorySecrets implements NotesAISecrets {
  readonly map = new Map<string, string>();
  async read(account: string): Promise<string | undefined> {
    return this.map.get(account);
  }
  async write(account: string, value: string): Promise<void> {
    this.map.set(account, value);
  }
  async delete(account: string): Promise<void> {
    this.map.delete(account);
  }
}

function createFakeAgentCenter() {
  const listeners = new Set<(event: AgentEvent) => void>();
  const pending = new Map<string, PendingPermission>();
  const resolvedOutcomes: Array<{ requestId: string; outcome: unknown }> = [];

  const emit = (event: AgentEvent) => {
    for (const listener of listeners) listener(event);
  };

  const center = {
    subscribe(listener: (event: AgentEvent) => void) {
      listeners.add(listener);
      for (const perm of pending.values()) {
        listener({ kind: "permissionRequested", presetId: "agy", permission: perm });
      }
      return () => listeners.delete(listener);
    },
    async connect() {
      return {};
    },
    async status() {
      return {
        state: "ready",
        activePreset: {
          id: "agy",
          name: "Antigravity",
          description: "agy",
          command: "agy",
          args: ["acp"],
          loginCommand: "agy login",
        },
        probe: {
          presetId: "agy",
          command: "agy",
          args: ["acp"],
          installed: true,
          resolvedPath: "/usr/local/bin/agy",
          version: "2.0.0",
          loginCommand: "agy login",
        },
        agentInfo: null,
        agentCapabilities: { loadSession: true },
        authMethods: [],
        agents: [
          {
            presetId: "agy",
            preset: {
              id: "agy",
              name: "Antigravity",
              description: "agy",
              command: "agy",
              args: ["acp"],
              loginCommand: "agy login",
            },
            state: "ready",
            probe: {
              presetId: "agy",
              command: "agy",
              args: ["acp"],
              installed: true,
              resolvedPath: "/usr/local/bin/agy",
              version: "2.0.0",
              loginCommand: "agy login",
            },
            agentInfo: null,
            agentCapabilities: { loadSession: true },
            authMethods: [],
          },
        ],
        notesMcp: { name: "sololab_notes", running: true, url: "http://127.0.0.1:47821/mcp" },
        memoryMcp: { name: "sololab_memory", running: true, url: "http://127.0.0.1:47823/mcp" },
        scratchCwd: "/tmp/sololab-scratch",
      };
    },
    async listSessions() {
      return {
        sessions: [
          {
            sessionId: "sess-1",
            presetId: "agy",
            cwd: "/Users/demo/project",
            title: "修复登录状态",
            updatedAt: "2026-12-14T04:00:00.000Z",
          },
        ],
      };
    },
    async listSessionMeta() {
      return {};
    },
    async newSession(params?: { cwd?: string; presetId?: string }) {
      const cwd = params?.cwd ?? "/tmp/sololab-scratch";
      const sessionId = "sess-created";
      emit({
        kind: "sessionCreated",
        presetId: "agy",
        sessionId,
        cwd,
        origin: "remote",
      });
      return { sessionId, cwd, presetId: "agy" };
    },
    async loadSession(params: { sessionId: string; cwd: string }) {
      emit({
        kind: "sessionLoadStarted",
        presetId: "agy",
        sessionId: params.sessionId,
        cwd: params.cwd,
        origin: "remote",
      });
      emit({
        kind: "sessionUpdate",
        presetId: "agy",
        notification: {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: "user_message_chunk",
            content: { type: "text", text: "之前的问题" },
          },
        },
      });
      emit({
        kind: "sessionUpdate",
        presetId: "agy",
        notification: {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "之前的回答" },
          },
        },
      });
      emit({
        kind: "sessionLoadFinished",
        presetId: "agy",
        sessionId: params.sessionId,
        cwd: params.cwd,
        origin: "remote",
      });
      return {};
    },
    async prompt(
      params: { sessionId: string; prompt: Array<{ type: string; text?: string }> },
      meta?: { origin?: "desktop" | "remote"; turnId?: string },
    ) {
      const turnId = meta?.turnId ?? "turn-1";
      const text = params.prompt.map((b) => b.text ?? "").join("\n");
      emit({
        kind: "promptStarted",
        presetId: "agy",
        sessionId: params.sessionId,
        turnId,
        origin: meta?.origin ?? "remote",
        text,
      });
      emit({
        kind: "sessionUpdate",
        presetId: "agy",
        notification: {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: `收到：${text}` },
          },
        },
      });
      emit({
        kind: "promptFinished",
        presetId: "agy",
        sessionId: params.sessionId,
        turnId,
        origin: meta?.origin ?? "remote",
        ok: true,
        stopReason: "end_turn",
      });
      return { stopReason: "end_turn" };
    },
    async cancel() {},
    async setConfigOption() {
      return { configOptions: [] };
    },
    async setMode() {
      return {};
    },
    pendingPermissions() {
      return [...pending.values()];
    },
    respondPermission(requestId: string, outcome: unknown) {
      const entry = pending.get(requestId);
      if (!entry) return;
      pending.delete(requestId);
      resolvedOutcomes.push({ requestId, outcome });
      emit({
        kind: "permissionResolved",
        presetId: "agy",
        requestId,
        sessionId: entry.sessionId,
        reason: "responded",
      });
    },
  };

  return {
    center: center as unknown as AgentCenter,
    emit,
    pending,
    resolvedOutcomes,
  };
}

describe("desktop 远程操控网关与隧道辅助", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it("能从 cloudflared 日志提取 trycloudflare 临时域名并识别 Fake-IP 网段", () => {
    const line = "2026-12-14T04:00:00Z INF |  https://gentle-river-solo-42.trycloudflare.com  |";
    expect(extractQuickTunnelUrl(line)).toBe("https://gentle-river-solo-42.trycloudflare.com");
    expect(extractQuickTunnelUrl("2026-12-14T04:00:00Z INF Starting tunnel")).toBeNull();
    expect(isFakeIpAddress("198.18.0.77")).toBe(true);
    expect(isFakeIpAddress("198.19.255.1")).toBe(true);
    expect(isFakeIpAddress("198.41.192.7")).toBe(false);
  });

  it("设备 Token 只在磁盘保存 SHA-256 哈希，不保存明文", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-remote-store-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const secrets = new MemorySecrets();
    const store = new RemoteControlStore({
      filePath: join(dir, "remote-control.json"),
      secrets,
    });

    const issued = await store.issueDevice("Hugo 的 iPhone");
    const rawDisk = await readFile(join(dir, "remote-control.json"), "utf8");
    expect(rawDisk).not.toContain(issued.accessToken);
    expect((await store.authenticateToken(issued.accessToken))?.deviceId).toBe(issued.deviceId);
    expect(await store.authenticateToken("invalid-token-12345678901234567890")).toBeNull();
  });

  it("网关严格拦截 Origin 跨域、防爆破配对码，并支持完整会话流与远程审批闭环", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-remote-gw-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const store = new RemoteControlStore({
      filePath: join(dir, "remote-control.json"),
      secrets: new MemorySecrets(),
    });
    const fake = createFakeAgentCenter();
    const mirror = new RemoteSessionMirror(fake.center);
    cleanups.push(async () => mirror.dispose());

    const gateway = new RemoteGateway({
      store,
      agentCenter: fake.center,
      projectsStore: {
        async list() {
          return {
            projects: [
              {
                path: "/Users/demo/project",
                name: "project",
                addedAt: "2026-12-14T00:00:00.000Z",
              },
            ],
            pinnedProjects: [],
            manualOrder: [],
          };
        },
      },
      mirror,
      hostName: "Hugo-MacBook-Pro",
    });
    const port = await gateway.start(0);
    cleanups.push(() => gateway.stop());
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. 携带 Origin 头的浏览器请求一律 403
    const browserRes = await fetch(`${baseUrl}/api/v1/ping`, {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(browserRes.status).toBe(403);

    // 2. 连续 5 次错误配对立即销毁票据
    const doomedTicket = await gateway.createPairingTicket(null);
    const doomedParsed = parsePairingInput(doomedTicket.localPairingUri);
    for (let i = 0; i < 5; i += 1) {
      const bad = await fetch(`${baseUrl}/api/v1/pair/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: "wrong_secret_value_12345678",
          deviceName: "Attacker",
        }),
      });
      expect(bad.status).toBe(401);
    }
    const afterLockout = await fetch(`${baseUrl}/api/v1/pair/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: doomedParsed.secret,
        deviceName: "Hugo iPhone",
      }),
    });
    expect(afterLockout.status).toBe(401);

    // 3. 正常配对一次成功，二次重放立刻失效
    const ticket = await gateway.createPairingTicket("https://demo.trycloudflare.com");
    expect(ticket.qrSvg).toContain("<svg");
    const parsed = parsePairingInput(ticket.localPairingUri);

    const claimRes = await fetch(`${baseUrl}/api/v1/pair/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: parsed.secret,
        deviceName: "Hugo 的 iPhone 16",
      }),
    });
    expect(claimRes.status).toBe(200);
    const claimed = (await claimRes.json()) as {
      deviceId: string;
      accessToken: string;
      hostName: string;
    };
    expect(claimed.hostName).toBe("Hugo-MacBook-Pro");

    const replayRes = await fetch(`${baseUrl}/api/v1/pair/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: parsed.secret,
        deviceName: "Replay",
      }),
    });
    expect(replayRes.status).toBe(401);

    const authHeaders = {
      Authorization: `Bearer ${claimed.accessToken}`,
      "Content-Type": "application/json",
    };

    // 4. Bootstrap 与打开历史会话
    const bootRes = await fetch(`${baseUrl}/api/v1/bootstrap`, { headers: authHeaders });
    expect(bootRes.status).toBe(200);
    const boot = (await bootRes.json()) as { sessions: Array<{ sessionId: string }> };
    expect(boot.sessions[0]?.sessionId).toBe("sess-1");

    const openRes = await fetch(`${baseUrl}/api/v1/sessions/sess-1/open`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ cwd: "/Users/demo/project", presetId: "agy" }),
    });
    expect(openRes.status).toBe(200);
    const opened = (await openRes.json()) as {
      snapshot: { hydrated: boolean; turns: Array<{ items: Array<{ text?: string }> }> };
    };
    expect(opened.snapshot.hydrated).toBe(true);
    expect(opened.snapshot.turns[0]?.items[0]?.text).toBe("之前的问题");

    // 5. WebSocket 连接（模拟 iOS SocketRocket 自动附带 Origin 头 + Bearer Token）、订阅会话实时流、审批工具权限与设备解绑踢下线
    const frames: RemoteServerFrame[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/v1/ws`, {
      headers: {
        Authorization: `Bearer ${claimed.accessToken}`,
        Origin: "https://demo.trycloudflare.com",
        "X-SoloLab-Client": "ios",
      },
    });
    ws.on("message", (raw) => {
      frames.push(JSON.parse(raw.toString("utf8")) as RemoteServerFrame);
    });
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });

    ws.send(JSON.stringify({ type: "subscribe.session", sessionId: "sess-1" }));
    await new Promise((r) => setTimeout(r, 30));

    const promptRes = await fetch(`${baseUrl}/api/v1/sessions/sess-1/prompt`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ text: "继续优化", presetId: "agy" }),
    });
    expect(promptRes.status).toBe(202);
    await new Promise((r) => setTimeout(r, 50));

    expect(frames.some((f) => f.type === "hello")).toBe(true);
    expect(frames.some((f) => f.type === "session.events" && f.sessionId === "sess-1")).toBe(true);

    // 模拟 Agent 请求审批权限
    const perm: PendingPermission = {
      requestId: "perm-1",
      sessionId: "sess-1",
      toolCall: { toolCallId: "tc-9", title: "执行命令" },
      options: [{ optionId: "allow_once", name: "允许一次", kind: "allow_once" }],
    };
    fake.pending.set("perm-1", perm);
    fake.emit({ kind: "permissionRequested", presetId: "agy", permission: perm });
    await new Promise((r) => setTimeout(r, 30));
    expect(frames.some((f) => f.type === "permission.requested")).toBe(true);

    const approveRes = await fetch(`${baseUrl}/api/v1/permissions/perm-1/respond`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        outcome: { outcome: "selected", optionId: "allow_once" },
      }),
    });
    expect(approveRes.status).toBe(200);
    expect(fake.resolvedOutcomes).toHaveLength(1);

    // 移除设备时 WebSocket 收到 4401 主动断开
    const closedCode = new Promise<number>((resolve) => {
      ws.once("close", (code) => resolve(code));
    });
    gateway.disconnectDevice(claimed.deviceId);
    expect(await closedCode).toBe(4401);
  });
});
