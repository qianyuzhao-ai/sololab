/**
 * SoloLab 本地远程操控网关（HTTP + WebSocket）。
 *
 * 安全与网络约束：
 * - 只监听 `127.0.0.1:<port>`，绝不暴露到局域网 `0.0.0.0`，外网流量统一经 `cloudflared` 出站隧道转发；
 * - 拒绝任何带浏览器 `Origin` 请求头的 HTTP 与 WebSocket 连接（403），彻底防止网页跨站请求或 DNS Rebinding；
 * - 配对使用 144-bit 高熵一次性密钥（120 秒有效、单次使用、连续错 5 次立即销毁）；
 * - `POST /api/v1/sessions/:id/prompt` 立即返回 `202 Accepted`（真正结果走 WebSocket `promptFinished` 与会话镜像），
 *   避开 Cloudflare 边缘节点对单次 HTTP 请求 100 秒超时（524）的限制。
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { hostname } from "node:os";
import { basename } from "node:path";
import type { AgentEvent } from "@sololab/agent-protocol";
import {
  buildPairingUri,
  MAX_PAIRING_FAILURES,
  PAIRING_TTL_MS,
  REMOTE_PROTOCOL_VERSION,
  type RemoteAgentInstanceSummary,
  type RemoteBootstrapResponse,
  type RemoteProjectSummary,
  type RemoteServerFrame,
  type RemoteSessionEvent,
  type RemoteSessionSummary,
  remoteCancelRequestSchema,
  remoteClientFrameSchema,
  remoteCreateSessionRequestSchema,
  remoteDevicePushRegistrationSchema,
  remoteOpenSessionRequestSchema,
  remotePairClaimRequestSchema,
  remotePromptRequestSchema,
  remoteRespondPermissionRequestSchema,
  remoteSessionLiveActivityTokenSchema,
  remoteSetConfigRequestSchema,
  remoteSetModeRequestSchema,
} from "@sololab/remote-protocol";
import QRCode from "qrcode";
import { type RawData, WebSocket, WebSocketServer } from "ws";
import type { AgentPresetId } from "../shared/agent.ts";
import type { RemotePairingTicketView } from "../shared/remote-control.ts";
import type { AgentCenter } from "./agent-center.ts";
import type { AgentProjectsStore } from "./agent-projects.ts";
import { getProjectsGitMeta } from "./git-branches.ts";
import type { RemoteControlStore, StoredPairedDevice } from "./remote-control-store.ts";
import type { RemoteSessionMirror, SessionMirrorNotification } from "./remote-session-mirror.ts";

const MAX_JSON_BODY_BYTES = 1024 * 1024;
const WS_BATCH_MS = 16;
const WS_HEARTBEAT_INTERVAL_MS = 25_000;
const WS_CLOSE_REVOKED = 4401;

type ActivePairingTicket = {
  secretSha256: Buffer;
  rawSecret: string;
  expiresAtMs: number;
  expiresAtIso: string;
  failures: number;
};

type ConnectedClient = {
  ws: WebSocket;
  deviceId: string;
  subscribedSessions: Set<string>;
  pendingBySession: Map<string, Array<{ seq: number; event: RemoteSessionEvent }>>;
  flushTimer?: NodeJS.Timeout;
  isAlive: boolean;
};

const VALID_PRESET_IDS = new Set<AgentPresetId>(["agy", "grok", "codex", "claude", "pi", "custom"]);

function toOptionalPresetId(raw: string | undefined): AgentPresetId | undefined {
  if (!raw) return undefined;
  return VALID_PRESET_IDS.has(raw as AgentPresetId) ? (raw as AgentPresetId) : undefined;
}

function sha256Buffer(raw: string): Buffer {
  return createHash("sha256").update(raw, "utf8").digest();
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : (chunk as Buffer);
    total += buf.byteLength;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new HttpError(413, "请求体超过 1 MB 上限");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "请求体不是合法的 JSON");
  }
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function isUnauthenticatedBrowserRequest(req: IncomingMessage): boolean {
  if (!req.headers.origin) return false;
  const hasAuth =
    typeof req.headers.authorization === "string" && req.headers.authorization.trim().length > 0;
  const hasNativeHeader = req.headers["x-sololab-client"] === "ios";
  return !hasAuth && !hasNativeHeader;
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export type RemoteGatewayDeps = {
  store: RemoteControlStore;
  agentCenter: AgentCenter;
  projectsStore: Pick<AgentProjectsStore, "list">;
  mirror: RemoteSessionMirror;
  onSessionLiveActivityToken?: (params: {
    deviceId: string;
    sessionId: string;
    token: string | null;
    environment?: "sandbox" | "production";
  }) => void;
  hostName?: string;
  onStateChange?: () => void;
};

export class RemoteGateway {
  readonly #deps: RemoteGatewayDeps;
  #server: Server | null = null;
  #wss: WebSocketServer | null = null;
  #port: number | null = null;
  #ticket: ActivePairingTicket | null = null;
  readonly #clients = new Set<ConnectedClient>();
  #heartbeatTimer: NodeJS.Timeout | undefined;
  #unsubCenter: (() => void) | undefined;
  #unsubMirror: (() => void) | undefined;

  constructor(deps: RemoteGatewayDeps) {
    this.#deps = deps;
  }

  get running(): boolean {
    return this.#server !== null && this.#port !== null;
  }

  get port(): number | null {
    return this.#port;
  }

  onlineDeviceIds(): Set<string> {
    const ids = new Set<string>();
    for (const client of this.#clients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        ids.add(client.deviceId);
      }
    }
    return ids;
  }

  /** 判断某台手机当前是否正通过 WebSocket 打开并盯着指定会话，用于避免前台重复弹推送。 */
  isDeviceWatchingSession(deviceId: string, sessionId: string): boolean {
    for (const client of this.#clients) {
      if (
        client.deviceId === deviceId &&
        client.ws.readyState === WebSocket.OPEN &&
        client.subscribedSessions.has(sessionId)
      ) {
        return true;
      }
    }
    return false;
  }

  async start(port: number): Promise<number> {
    if (this.running && this.#port === port) {
      return port;
    }
    await this.stop();

    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_JSON_BODY_BYTES });
    const server = createServer((req, res) => {
      void this.#handleHttp(req, res);
    });

    server.on("upgrade", (req, socket, head) => {
      void this.#handleUpgrade(wss, req, socket, head);
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", reject);
        resolve();
      });
    });

    const address = server.address() as AddressInfo;
    this.#server = server;
    this.#wss = wss;
    this.#port = address.port;

    this.#unsubCenter = this.#deps.agentCenter.subscribe((event) => this.#onCenterEvent(event));
    this.#unsubMirror = this.#deps.mirror.subscribe((note) => this.#onMirrorNotification(note));
    this.#heartbeatTimer = setInterval(() => this.#tickHeartbeat(), WS_HEARTBEAT_INTERVAL_MS);

    this.#deps.onStateChange?.();
    return address.port;
  }

  async stop(): Promise<void> {
    clearInterval(this.#heartbeatTimer);
    this.#heartbeatTimer = undefined;
    this.#unsubCenter?.();
    this.#unsubCenter = undefined;
    this.#unsubMirror?.();
    this.#unsubMirror = undefined;
    this.#ticket = null;

    for (const client of this.#clients) {
      clearTimeout(client.flushTimer);
      try {
        client.ws.close(1001, "Gateway stopping");
      } catch {
        // 忽略已断开的连接。
      }
    }
    this.#clients.clear();

    const wss = this.#wss;
    this.#wss = null;
    if (wss) {
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }

    const server = this.#server;
    this.#server = null;
    this.#port = null;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    this.#deps.onStateChange?.();
  }

  /** 主动踢掉某台已被用户移除的手机设备。 */
  disconnectDevice(deviceId: string): void {
    let changed = false;
    for (const client of [...this.#clients]) {
      if (client.deviceId !== deviceId) continue;
      clearTimeout(client.flushTimer);
      this.#clients.delete(client);
      changed = true;
      try {
        client.ws.close(WS_CLOSE_REVOKED, "Device revoked");
      } catch {
        // 忽略关闭异常。
      }
    }
    if (changed) {
      this.#deps.onStateChange?.();
    }
  }

  /** 生成一张 120 秒有效的一次性配对二维码与链接。 */
  async createPairingTicket(publicBaseUrl: string | null): Promise<RemotePairingTicketView> {
    if (!this.running || !this.#port) {
      throw new Error("远程网关尚未启动，请先打开远程操控开关");
    }
    const localBaseUrl = `http://127.0.0.1:${this.#port}`;
    const effectiveBaseUrl = publicBaseUrl?.trim() || localBaseUrl;
    const rawSecret = randomBytes(18).toString("base64url");
    const expiresAtMs = Date.now() + PAIRING_TTL_MS;
    const expiresAtIso = new Date(expiresAtMs).toISOString();

    this.#ticket = {
      secretSha256: sha256Buffer(rawSecret),
      rawSecret,
      expiresAtMs,
      expiresAtIso,
      failures: 0,
    };

    const pairingUri = buildPairingUri({
      v: 1,
      baseUrl: effectiveBaseUrl,
      secret: rawSecret,
      expiresAt: expiresAtIso,
    });
    const localPairingUri = buildPairingUri({
      v: 1,
      baseUrl: localBaseUrl,
      secret: rawSecret,
      expiresAt: expiresAtIso,
    });
    const qrSvg = await QRCode.toString(pairingUri, {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "M",
    });

    return {
      pairingUri,
      localPairingUri,
      qrSvg,
      baseUrl: effectiveBaseUrl,
      expiresAt: expiresAtIso,
    };
  }

  #hostName(): string {
    return this.#deps.hostName ?? hostname();
  }

  async #handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (isUnauthenticatedBrowserRequest(req)) {
        throw new HttpError(403, "拒绝来自网页浏览器的跨域请求");
      }
      const method = req.method ?? "GET";
      const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = parsedUrl.pathname;

      if (method === "GET" && path === "/api/v1/ping") {
        sendJson(res, 200, { ok: true, protocolVersion: REMOTE_PROTOCOL_VERSION });
        return;
      }

      if (method === "POST" && path === "/api/v1/pair/claim") {
        await this.#handlePairClaim(req, res);
        return;
      }

      const device = await this.#requireDevice(req);

      if (method === "GET" && path === "/api/v1/bootstrap") {
        const bootstrap = await this.#buildBootstrap();
        sendJson(res, 200, bootstrap);
        return;
      }

      if (method === "POST" && path === "/api/v1/sessions") {
        const body = remoteCreateSessionRequestSchema.parse(await readJsonBody(req));
        const created = await this.#deps.agentCenter.newSession(
          {
            cwd: body.cwd,
            presetId: toOptionalPresetId(body.presetId),
          },
          "user",
          "remote",
        );
        const snapshot =
          this.#deps.mirror.getSnapshot(created.sessionId) ??
          (await this.#deps.mirror.openSession({
            sessionId: created.sessionId,
            cwd: created.cwd,
            presetId: created.presetId,
          }));
        sendJson(res, 201, {
          sessionId: created.sessionId,
          cwd: created.cwd,
          presetId: created.presetId,
          snapshot,
        });
        return;
      }

      const sessionMatch = /^\/api\/v1\/sessions\/([^/]+)\/(open|prompt|cancel|config|mode)$/.exec(
        path,
      );
      if (method === "POST" && sessionMatch) {
        const sessionId = decodeURIComponent(sessionMatch[1] ?? "");
        const action = sessionMatch[2];
        await this.#handleSessionAction(sessionId, action ?? "", req, res);
        return;
      }

      const liveActMatch = /^\/api\/v1\/sessions\/([^/]+)\/live-activity-token$/.exec(path);
      if (method === "PUT" && liveActMatch) {
        const sessionId = decodeURIComponent(liveActMatch[1] ?? "");
        const body = remoteSessionLiveActivityTokenSchema.parse(await readJsonBody(req));
        this.#deps.onSessionLiveActivityToken?.({
          deviceId: device.deviceId,
          sessionId,
          token: body.activityPushToken,
          environment: body.apnsEnvironment ?? device.pushRegistration?.apnsEnvironment,
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      const permMatch = /^\/api\/v1\/permissions\/([^/]+)\/respond$/.exec(path);
      if (method === "POST" && permMatch) {
        const requestId = decodeURIComponent(permMatch[1] ?? "");
        const body = remoteRespondPermissionRequestSchema.parse(await readJsonBody(req));
        this.#deps.agentCenter.respondPermission(requestId, body.outcome);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === "PUT" && path === "/api/v1/devices/current/push-token") {
        const reg = remoteDevicePushRegistrationSchema.parse(await readJsonBody(req));
        await this.#deps.store.updatePushRegistration(device.deviceId, reg);
        this.#deps.onStateChange?.();
        sendJson(res, 200, { ok: true });
        return;
      }

      throw new HttpError(404, "未找到对应的接口路径");
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      const isZod = error && typeof error === "object" && "issues" in error;
      sendJson(res, isZod ? 400 : 500, { error: message });
    }
  }

  async #handlePairClaim(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parsed = remotePairClaimRequestSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) {
      throw new HttpError(400, "配对请求参数不完整");
    }

    const ticket = this.#ticket;
    if (!ticket || Date.now() > ticket.expiresAtMs) {
      this.#ticket = null;
      throw new HttpError(401, "配对码已过期，请在 Mac 设置页重新点击配对");
    }

    const incomingDigest = sha256Buffer(parsed.data.secret);
    const matched =
      incomingDigest.length === ticket.secretSha256.length &&
      timingSafeEqual(incomingDigest, ticket.secretSha256);

    if (!matched) {
      ticket.failures += 1;
      if (ticket.failures >= MAX_PAIRING_FAILURES) {
        this.#ticket = null;
        throw new HttpError(401, "配对失败次数过多，当前配对码已作废，请在 Mac 上重新生成");
      }
      throw new HttpError(401, "配对密钥无效");
    }

    // 单次有效：命中后立即销毁票据。
    this.#ticket = null;
    const issued = await this.#deps.store.issueDevice(parsed.data.deviceName);
    this.#deps.onStateChange?.();

    sendJson(res, 200, {
      protocolVersion: REMOTE_PROTOCOL_VERSION,
      deviceId: issued.deviceId,
      accessToken: issued.accessToken,
      hostName: this.#hostName(),
    });
  }

  async #handleSessionAction(
    sessionId: string,
    action: string,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    if (!sessionId) throw new HttpError(400, "缺少 sessionId");

    switch (action) {
      case "open": {
        const body = remoteOpenSessionRequestSchema.parse(await readJsonBody(req));
        const snapshot = await this.#deps.mirror.openSession({
          sessionId,
          cwd: body.cwd,
          presetId: toOptionalPresetId(body.presetId),
        });
        const pendingPermissions = this.#deps.agentCenter
          .pendingPermissions()
          .filter((item) => item.sessionId === sessionId);
        sendJson(res, 200, { snapshot, pendingPermissions });
        return;
      }

      case "prompt": {
        const body = remotePromptRequestSchema.parse(await readJsonBody(req));
        const turnId = body.turnId?.trim() || randomUUID();
        const presetId = toOptionalPresetId(body.presetId);
        // 异步执行底层 prompt，立即回 202 避开 Cloudflare 100 秒 HTTP 超时；执行进度和错误均通过 WS 与 Mirror 推送。
        void this.#deps.agentCenter
          .prompt(
            {
              sessionId,
              prompt: [{ type: "text", text: body.text }],
              presetId,
            },
            { origin: "remote", turnId },
          )
          .catch(() => {
            // prompt 内部已发出 promptFinished 错误事件，这里兜底吞掉未捕获拒绝。
          });
        sendJson(res, 202, { accepted: true, turnId });
        return;
      }

      case "cancel": {
        const body = remoteCancelRequestSchema.parse(await readJsonBody(req));
        await this.#deps.agentCenter.cancel({
          sessionId,
          presetId: toOptionalPresetId(body.presetId),
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      case "config": {
        const body = remoteSetConfigRequestSchema.parse(await readJsonBody(req));
        const updated = await this.#deps.agentCenter.setConfigOption({
          sessionId,
          configId: body.configId,
          value: body.value,
          presetId: toOptionalPresetId(body.presetId),
        });
        sendJson(res, 200, { configOptions: updated.configOptions });
        return;
      }

      case "mode": {
        const body = remoteSetModeRequestSchema.parse(await readJsonBody(req));
        await this.#deps.agentCenter.setMode({
          sessionId,
          modeId: body.modeId,
          presetId: toOptionalPresetId(body.presetId),
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      default:
        throw new HttpError(404, "不支持的会话动作");
    }
  }

  async #requireDevice(req: IncomingMessage): Promise<StoredPairedDevice> {
    const token = extractBearerToken(req);
    if (!token) {
      throw new HttpError(401, "缺少设备鉴权令牌");
    }
    const device = await this.#deps.store.authenticateToken(token);
    if (!device) {
      throw new HttpError(401, "设备令牌无效或已被移除");
    }
    return device;
  }

  async #handleUpgrade(
    wss: WebSocketServer,
    req: IncomingMessage,
    socket: import("node:stream").Duplex,
    head: Buffer,
  ): Promise<void> {
    if (isUnauthenticatedBrowserRequest(req)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (parsedUrl.pathname !== "/api/v1/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const token = extractBearerToken(req);
    const device = token ? await this.#deps.store.authenticateToken(token) : null;
    if (!device) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      void this.#attachClient(ws, device.deviceId);
    });
  }

  async #attachClient(ws: WebSocket, deviceId: string): Promise<void> {
    const client: ConnectedClient = {
      ws,
      deviceId,
      subscribedSessions: new Set(),
      pendingBySession: new Map(),
      isAlive: true,
    };
    this.#clients.add(client);
    this.#deps.onStateChange?.();

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("message", (raw: RawData) => {
      this.#handleClientMessage(client, raw);
    });

    ws.on("close", () => {
      clearTimeout(client.flushTimer);
      this.#clients.delete(client);
      this.#deps.onStateChange?.();
    });

    ws.on("error", () => {
      clearTimeout(client.flushTimer);
      this.#clients.delete(client);
      this.#deps.onStateChange?.();
    });

    try {
      const agents = await this.#buildAgentSummaries();
      this.#sendFrame(client, {
        type: "hello",
        protocolVersion: REMOTE_PROTOCOL_VERSION,
        hostName: this.#hostName(),
        agents,
        pendingPermissions: this.#deps.agentCenter.pendingPermissions(),
      });
    } catch {
      // 忽略握手刚断连的情况。
    }
  }

  #handleClientMessage(client: ConnectedClient, raw: RawData): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw.toString("utf8"));
    } catch {
      return;
    }
    const frameResult = remoteClientFrameSchema.safeParse(parsedJson);
    if (!frameResult.success) return;
    const frame = frameResult.data;

    switch (frame.type) {
      case "ping":
        this.#sendFrame(client, { type: "pong", ts: frame.ts });
        return;

      case "subscribe.session": {
        client.subscribedSessions.add(frame.sessionId);
        if (frame.afterSeq !== undefined) {
          const missed = this.#deps.mirror.getEventsAfter(frame.sessionId, frame.afterSeq);
          if (missed === null) {
            const snap = this.#deps.mirror.getSnapshot(frame.sessionId);
            if (snap) {
              this.#sendFrame(client, {
                type: "session.snapshot",
                sessionId: frame.sessionId,
                snapshot: snap,
              });
            }
          } else if (missed.length > 0) {
            this.#sendFrame(client, {
              type: "session.events",
              sessionId: frame.sessionId,
              events: missed,
            });
          }
        }
        return;
      }

      case "unsubscribe.session":
        client.subscribedSessions.delete(frame.sessionId);
        client.pendingBySession.delete(frame.sessionId);
        return;
    }
  }

  #onCenterEvent(event: AgentEvent): void {
    switch (event.kind) {
      case "permissionRequested":
        this.#broadcast({
          type: "permission.requested",
          presetId: event.presetId,
          permission: event.permission,
        });
        return;

      case "permissionResolved":
        this.#broadcast({
          type: "permission.resolved",
          presetId: event.presetId,
          requestId: event.requestId,
          sessionId: event.sessionId,
          reason: event.reason,
        });
        return;

      case "sessionCreated":
      case "promptStarted":
      case "promptFinished":
        this.#broadcast({ type: "sessions.changed" });
        return;

      case "stateChanged":
        void this.#buildAgentSummaries()
          .then((agents) => this.#broadcast({ type: "agents.changed", agents }))
          .catch(() => {});
        return;

      default:
        return;
    }
  }

  #onMirrorNotification(note: SessionMirrorNotification): void {
    for (const client of this.#clients) {
      if (!client.subscribedSessions.has(note.sessionId)) continue;
      if (note.kind === "reset") {
        client.pendingBySession.delete(note.sessionId);
        this.#sendFrame(client, {
          type: "session.snapshot",
          sessionId: note.sessionId,
          snapshot: note.snapshot,
        });
        continue;
      }

      let queue = client.pendingBySession.get(note.sessionId);
      if (!queue) {
        queue = [];
        client.pendingBySession.set(note.sessionId, queue);
      }
      queue.push({ seq: note.seq, event: note.event });

      if (note.event.kind !== "update") {
        this.#flushClientSessionQueue(client);
      } else {
        client.flushTimer ??= setTimeout(() => this.#flushClientSessionQueue(client), WS_BATCH_MS);
      }
    }
  }

  #flushClientSessionQueue(client: ConnectedClient): void {
    clearTimeout(client.flushTimer);
    client.flushTimer = undefined;
    if (client.pendingBySession.size === 0) return;
    for (const [sessionId, events] of client.pendingBySession) {
      if (events.length === 0) continue;
      this.#sendFrame(client, {
        type: "session.events",
        sessionId,
        events,
      });
    }
    client.pendingBySession.clear();
  }

  #tickHeartbeat(): void {
    for (const client of [...this.#clients]) {
      if (!client.isAlive) {
        clearTimeout(client.flushTimer);
        this.#clients.delete(client);
        client.ws.terminate();
        this.#deps.onStateChange?.();
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        // 忽略已关闭连接。
      }
    }
  }

  #broadcast(frame: RemoteServerFrame): void {
    for (const client of this.#clients) {
      this.#sendFrame(client, frame);
    }
  }

  #sendFrame(client: ConnectedClient, frame: RemoteServerFrame): void {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    try {
      client.ws.send(JSON.stringify(frame));
    } catch {
      // 忽略单连接发送失败。
    }
  }

  async #buildAgentSummaries(): Promise<RemoteAgentInstanceSummary[]> {
    const status = await this.#deps.agentCenter.status();
    return status.agents.map((agent) => ({
      presetId: agent.presetId,
      name: agent.preset.name,
      state: agent.state,
      ...(agent.reason ? { reason: agent.reason } : {}),
      installed: agent.probe.installed,
      isDefault: agent.presetId === status.activePreset.id,
      ...(agent.initialConfigOptions ? { initialConfigOptions: agent.initialConfigOptions } : {}),
      ...(agent.initialModes ? { initialModes: agent.initialModes } : {}),
    }));
  }

  async #buildBootstrap(): Promise<RemoteBootstrapResponse> {
    await this.#deps.agentCenter.connect().catch(() => {});
    const [status, sessionsRes, sessionMeta, projectsSnap] = await Promise.all([
      this.#deps.agentCenter.status(),
      this.#deps.agentCenter.listSessions().catch(() => ({ sessions: [] })),
      this.#deps.agentCenter
        .listSessionMeta()
        .catch(() => ({}) as Record<string, { customTitle?: string; pinned?: boolean }>),
      this.#deps.projectsStore.list(),
    ]);

    const projectPathsSet = new Set<string>(projectsSnap.projects.map((p) => p.path));
    for (const s of sessionsRes.sessions) {
      if (s.cwd && s.cwd !== status.scratchCwd) {
        projectPathsSet.add(s.cwd);
      }
    }
    const allProjectPaths = [...projectPathsSet];
    const gitMeta =
      allProjectPaths.length > 0 ? await getProjectsGitMeta(allProjectPaths).catch(() => ({})) : {};
    const pinnedSet = new Set(projectsSnap.pinnedProjects);

    const projects: RemoteProjectSummary[] = allProjectPaths.map((path) => {
      const saved = projectsSnap.projects.find((item) => item.path === path);
      const git = (
        gitMeta as Record<
          string,
          { branch: string | null; repoName: string | null; isWorktree: boolean }
        >
      )[path];
      return {
        path,
        name: saved?.name || basename(path) || path,
        pinned: pinnedSet.has(path),
        branch: git?.branch ?? null,
        repoName: git?.repoName ?? null,
        isWorktree: git?.isWorktree ?? false,
      };
    });

    const sessions: RemoteSessionSummary[] = sessionsRes.sessions.map((item) => {
      const presetId = item.presetId ?? status.activePreset.id;
      const metaKey = `${presetId}:${item.sessionId}`;
      const meta = sessionMeta[metaKey];
      const title = meta?.customTitle?.trim() || item.title?.trim() || "未命名会话";
      return {
        sessionId: item.sessionId,
        presetId,
        cwd: item.cwd,
        title,
        updatedAt: item.updatedAt ?? null,
        pinned: Boolean(meta?.pinned),
        isRunning: this.#deps.mirror.isSessionRunning(item.sessionId),
      };
    });

    return {
      protocolVersion: REMOTE_PROTOCOL_VERSION,
      hostName: this.#hostName(),
      scratchCwd: status.scratchCwd,
      activePresetId: status.activePreset.id,
      agents: status.agents.map((agent) => ({
        presetId: agent.presetId,
        name: agent.preset.name,
        state: agent.state,
        ...(agent.reason ? { reason: agent.reason } : {}),
        installed: agent.probe.installed,
        isDefault: agent.presetId === status.activePreset.id,
        ...(agent.initialConfigOptions ? { initialConfigOptions: agent.initialConfigOptions } : {}),
        ...(agent.initialModes ? { initialModes: agent.initialModes } : {}),
      })),
      projects,
      sessions,
      pendingPermissions: this.#deps.agentCenter.pendingPermissions(),
    };
  }
}
