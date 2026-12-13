import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as createHttp2Server } from "node:http2";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentEvent } from "@sololab/agent-protocol";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentCenter } from "../src/main/agent-center.ts";
import type { NotesAISecrets } from "../src/main/notes-ai-keychain.ts";
import { RemoteActivityPublisher } from "../src/main/remote-activity-publisher.ts";
import { ApnsPushSender, createApnsProviderJwt } from "../src/main/remote-apns.ts";
import { RemoteControlStore } from "../src/main/remote-control-store.ts";
import { RemoteSessionMirror } from "../src/main/remote-session-mirror.ts";

class StrictKeychainSecrets implements NotesAISecrets {
  readonly map = new Map<string, string>();
  async read(account: string): Promise<string | undefined> {
    return this.map.get(account);
  }
  async write(account: string, value: string): Promise<void> {
    // 与真实 macOS `security -i` 一致：拒绝任何带换行符的原始多行密钥。
    if (/[\r\n\0]/.test(value)) {
      throw new Error("Keychain value must not contain newlines");
    }
    this.map.set(account, value);
  }
  async delete(account: string): Promise<void> {
    this.map.delete(account);
  }
}

describe("APNs ES256 签名与灵动岛/锁屏推送调度", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it("生成 64 字节 ieee-p1363 签名的 ES256 JWT，且多行 .p8 密钥可安全存入单行钥匙串", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const p8Pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

    const jwt = createApnsProviderJwt({
      teamId: "A1B2C3D4E5",
      keyId: "K1K2K3K4K5",
      p8Pem,
      issuedAtSec: 1_700_000_000,
    });
    const parts = jwt.split(".");
    expect(parts).toHaveLength(3);
    const sigBytes = Buffer.from(parts[2] ?? "", "base64url");
    expect(sigBytes.byteLength).toBe(64);
    const valid = verify(
      "sha256",
      Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      sigBytes,
    );
    expect(valid).toBe(true);

    const dir = await mkdtemp(join(tmpdir(), "sololab-apns-store-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const secrets = new StrictKeychainSecrets();
    const store = new RemoteControlStore({
      filePath: join(dir, "remote-control.json"),
      secrets,
    });

    await store.saveSettings({
      apns: {
        mode: "direct",
        environment: "sandbox",
        teamId: "A1B2C3D4E5",
        keyId: "K1K2K3K4K5",
        p8Key: p8Pem,
      },
    });
    const diskJson = await readFile(join(dir, "remote-control.json"), "utf8");
    expect(diskJson).not.toContain("PRIVATE KEY");
    const creds = await store.resolveApnsCredentials();
    expect(creds.mode).toBe("direct");
  });

  it("通过 HTTP/2 完成灵动岛 Push-to-Start、锁屏快捷审批通知、结束推送与失效 Token 自动清理", async () => {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const p8Pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

    const receivedRequests: Array<{
      path: string;
      pushType: string;
      topic: string;
      priority: string;
      body: Record<string, unknown>;
    }> = [];
    let nextStatus = 200;

    const h2Server = createHttp2Server((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
          string,
          unknown
        >;
        receivedRequests.push({
          path: req.headers[":path"] ?? "",
          pushType: String(req.headers["apns-push-type"] ?? ""),
          topic: String(req.headers["apns-topic"] ?? ""),
          priority: String(req.headers["apns-priority"] ?? ""),
          body: parsed,
        });
        if (nextStatus === 410) {
          res.writeHead(410, { "content-type": "application/json" });
          res.end(JSON.stringify({ reason: "Unregistered" }));
          return;
        }
        res.writeHead(200, { "apns-id": "mock-apns-id-1" });
        res.end();
      });
    });

    await new Promise<void>((resolve) => h2Server.listen(0, "127.0.0.1", () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => h2Server.close(() => resolve())));
    const h2Port = (h2Server.address() as AddressInfo).port;

    const dir = await mkdtemp(join(tmpdir(), "sololab-apns-pub-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const store = new RemoteControlStore({
      filePath: join(dir, "remote-control.json"),
      secrets: new StrictKeychainSecrets(),
    });
    await store.saveSettings({
      apns: {
        mode: "direct",
        environment: "sandbox",
        bundleId: "com.sololab.mobile",
        teamId: "A1B2C3D4E5",
        keyId: "K1K2K3K4K5",
        p8Key: p8Pem,
      },
    });

    const device = await store.issueDevice("Hugo iPhone");
    const alertToken = "aa11bb22".repeat(8);
    const pushToStartToken = "cc33dd44".repeat(8);
    const activityUpdateToken = "ee55ff66".repeat(8);
    await store.updatePushRegistration(device.deviceId, {
      apnsEnvironment: "sandbox",
      apnsDeviceToken: alertToken,
      liveActivityPushToStartToken: pushToStartToken,
    });

    const listeners = new Set<(event: AgentEvent) => void>();
    const emit = (event: AgentEvent) => {
      for (const l of listeners) l(event);
    };
    const fakeCenter = {
      subscribe(listener: (event: AgentEvent) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      async loadSession() {
        return {};
      },
      async status() {
        return { activePreset: { id: "agy" }, agents: [] };
      },
    } as unknown as AgentCenter;

    const mirror = new RemoteSessionMirror(fakeCenter);
    cleanups.push(async () => mirror.dispose());

    let watching = false;
    const sender = new ApnsPushSender({
      customOriginByEnv: { sandbox: `http://127.0.0.1:${h2Port}` },
    });
    const publisher = new RemoteActivityPublisher({
      store,
      agentCenter: fakeCenter,
      mirror,
      sender,
      hostName: "Hugo-Mac",
      isDeviceWatchingSession: () => watching,
    });
    cleanups.push(async () => publisher.dispose());

    // 1. 发起任务 -> 触发灵动岛 Push-to-Start
    emit({
      kind: "promptStarted",
      presetId: "agy",
      sessionId: "sess-live-1",
      turnId: "t-1",
      origin: "desktop",
      text: "重构登录组件",
    });
    await new Promise((r) => setTimeout(r, 40));

    expect(receivedRequests[0]).toMatchObject({
      path: `/3/device/${pushToStartToken}`,
      pushType: "liveactivity",
      topic: "com.sololab.mobile.push-type.liveactivity",
    });
    expect((receivedRequests[0]?.body.aps as { event?: string } | undefined)?.event).toBe("start");

    // 2. 手机上报单会话灵动岛更新 Token，随后触发权限审批
    publisher.registerSessionActivityToken({
      deviceId: device.deviceId,
      sessionId: "sess-live-1",
      token: activityUpdateToken,
      environment: "sandbox",
    });

    emit({
      kind: "permissionRequested",
      presetId: "agy",
      permission: {
        requestId: "req-99",
        sessionId: "sess-live-1",
        toolCall: {
          toolCallId: "tc-99",
          title: "执行命令",
          rawInput: { command: "git status" },
        },
        options: [
          { optionId: "opt_once", name: "允许一次", kind: "allow_once" },
          { optionId: "opt_always", name: "始终允许", kind: "allow_always" },
        ],
      },
    });
    await new Promise((r) => setTimeout(r, 40));

    const liveApproval = receivedRequests.find(
      (r) => r.path === `/3/device/${activityUpdateToken}` && r.pushType === "liveactivity",
    );
    expect(
      (liveApproval?.body.aps as { "content-state"?: { phase?: string } })?.["content-state"]
        ?.phase,
    ).toBe("approval");

    const lockAlert = receivedRequests.find(
      (r) => r.path === `/3/device/${alertToken}` && r.pushType === "alert",
    );
    expect((lockAlert?.body.aps as { category?: string })?.category).toBe("SOLOLAB_PERMISSION");
    expect(lockAlert?.body.sololab).toMatchObject({
      kind: "permission",
      requestId: "req-99",
      allowOnceOptionId: "opt_once",
      allowAlwaysOptionId: "opt_always",
    });

    // 3. 当手机正在前台盯着该会话时，promptFinished 只发灵动岛 end，不重复弹完成横幅
    watching = true;
    const countBeforeFinish = receivedRequests.length;
    emit({
      kind: "promptFinished",
      presetId: "agy",
      sessionId: "sess-live-1",
      turnId: "t-1",
      origin: "desktop",
      ok: true,
      stopReason: "end_turn",
    });
    await new Promise((r) => setTimeout(r, 40));
    const afterFinish = receivedRequests.slice(countBeforeFinish);
    expect(afterFinish).toHaveLength(1);
    expect((afterFinish[0]?.body.aps as { event?: string } | undefined)?.event).toBe("end");

    // 4. APNs 返回 410 Unregistered 时自动清理失效 Token
    nextStatus = 410;
    const testResult = await publisher.sendTestPush();
    expect(testResult.failedCount).toBe(1);
    const updatedDevices = await store.listDevices(new Set());
    expect(updatedDevices[0]?.pushRegistered).toBe(false);
  });
});
