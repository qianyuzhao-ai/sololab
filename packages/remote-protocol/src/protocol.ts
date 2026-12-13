/**
 * SoloLab 远程操控网关（127.0.0.1 + cloudflared 隧道）的跨端通信契约与校验规则。
 *
 * 这里定义两样东西：
 * 1. 配对链接 `sololab://pair?...` 的编解码（既支持相机扫码，也支持通用剪贴板一键粘贴）；
 * 2. REST 接口入参校验（Zod）与 WebSocket 双向消息帧类型。
 */
import type {
  AgentConnectionState,
  PendingPermission,
  RequestPermissionOutcome,
  SessionConfigOption,
  SessionModeState,
  StopReason,
} from "@sololab/agent-protocol/types";
import { z } from "zod";
import type { RemoteSessionEvent, RemoteSessionSnapshot } from "./session-state.ts";

export const REMOTE_PROTOCOL_VERSION = 1;
export const DEFAULT_REMOTE_PORT = 17890;
export const PAIRING_TTL_MS = 120_000;
export const MAX_PAIRING_FAILURES = 5;

/** 配对二维码与剪贴板链接里承载的一次性握手参数。 */
export type RemotePairingPayload = {
  v: 1;
  baseUrl: string;
  secret: string;
  expiresAt: string;
};

/** 归一化服务端地址：去掉末尾斜杠，仅允许 https:// 或本机回环 http://127.0.0.1 / localhost。 */
export function normalizeRemoteBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("连接地址不能为空");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("连接地址格式不正确，需以 https:// 开头");
  }
  if (parsed.username || parsed.password) {
    throw new Error("连接地址不能包含账号密码");
  }
  const isLoopbackHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "[::1]");
  if (parsed.protocol !== "https:" && !isLoopbackHttp) {
    throw new Error("远程连接必须使用 https://（仅本机模拟器调试允许 http://127.0.0.1）");
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

/** 把配对参数编码成 `sololab://pair?...` 链接，方便二维码承载或直接复制粘贴。 */
export function buildPairingUri(payload: RemotePairingPayload): string {
  const baseUrl = normalizeRemoteBaseUrl(payload.baseUrl);
  const params = new URLSearchParams({
    v: String(payload.v),
    url: baseUrl,
    secret: payload.secret.trim(),
    exp: payload.expiresAt,
  });
  return `sololab://pair?${params.toString()}`;
}

/** 从扫码结果或剪贴板文本里解析出配对参数。 */
export function parsePairingInput(raw: string): RemotePairingPayload {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("配对链接为空");

  if (trimmed.startsWith("{")) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      throw new Error("配对二维码内容不是合法的链接或 JSON");
    }
    const parsed = remotePairingPayloadSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error("配对二维码字段不完整");
    }
    return {
      ...parsed.data,
      baseUrl: normalizeRemoteBaseUrl(parsed.data.baseUrl),
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("无法识别该配对链接，请扫描或复制 SoloLab 设置页生成的配对码");
  }

  if (url.protocol !== "sololab:") {
    throw new Error("不是 SoloLab 配对链接（需以 sololab://pair 开头）");
  }
  const version = Number(url.searchParams.get("v") ?? "1");
  if (version !== 1) {
    throw new Error(`暂不支持该配对协议版本（v=${version}），请升级两端版本`);
  }
  const baseUrl = url.searchParams.get("url")?.trim() ?? "";
  const secret = url.searchParams.get("secret")?.trim() ?? "";
  const expiresAt = url.searchParams.get("exp")?.trim() ?? "";
  const checked = remotePairingPayloadSchema.safeParse({
    v: 1,
    baseUrl,
    secret,
    expiresAt,
  });
  if (!checked.success) {
    throw new Error("配对链接缺少关键参数");
  }
  return {
    v: 1,
    baseUrl: normalizeRemoteBaseUrl(checked.data.baseUrl),
    secret: checked.data.secret,
    expiresAt: checked.data.expiresAt,
  };
}

export const remotePairingPayloadSchema = z.object({
  v: z.literal(1),
  baseUrl: z.string().trim().min(1).max(512),
  secret: z.string().trim().min(16).max(256),
  expiresAt: z.string().trim().min(1).max(64),
});

export const remotePairClaimRequestSchema = z.object({
  secret: z.string().trim().min(16).max(256),
  deviceName: z.string().trim().min(1).max(80),
});

export type RemotePairClaimRequest = z.infer<typeof remotePairClaimRequestSchema>;

export type RemotePairClaimResponse = {
  protocolVersion: number;
  deviceId: string;
  accessToken: string;
  hostName: string;
};

export type RemotePingResponse = {
  ok: true;
  protocolVersion: number;
};

/** 二期 APNs 锁屏通知与灵动岛（Live Activities）设备令牌注册结构。 */
export const remoteDevicePushRegistrationSchema = z.object({
  apnsEnvironment: z.enum(["sandbox", "production"]).optional(),
  apnsDeviceToken: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{32,512}$/, "APNs 设备 Token 必须是十六进制字符串")
    .optional(),
  liveActivityPushToStartToken: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{32,512}$/, "灵动岛 Push-to-Start Token 必须是十六进制字符串")
    .optional(),
});

export type RemoteDevicePushRegistration = z.infer<typeof remoteDevicePushRegistrationSchema>;

/** 单会话活跃灵动岛的 Push-to-Update 令牌上报入参（传 null 表示该灵动岛已关闭）。 */
export const remoteSessionLiveActivityTokenSchema = z.object({
  activityPushToken: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{32,512}$/, "灵动岛更新 Token 必须是十六进制字符串")
    .nullable(),
  apnsEnvironment: z.enum(["sandbox", "production"]).optional(),
});

export type RemoteSessionLiveActivityTokenRequest = z.infer<
  typeof remoteSessionLiveActivityTokenSchema
>;

/** iOS 锁屏交互式审批通知分类与按钮动作常量（前后端与原生通知扩展严格对齐）。 */
export const SOLOLAB_PERMISSION_CATEGORY = "SOLOLAB_PERMISSION";
export const SOLOLAB_ACTION_ALLOW_ONCE = "ALLOW_ONCE";
export const SOLOLAB_ACTION_ALLOW_ALWAYS = "ALLOW_ALWAYS";
export const SOLOLAB_ACTION_REJECT = "REJECT";

/** iOS ActivityKit `ActivityAttributes` 类型名（与 Swift Widget 扩展里的结构体名严格一致）。 */
export const SOLOLAB_LIVE_ACTIVITY_ATTRIBUTES_TYPE = "SoloLabTaskAttributes";

export type SoloLabLiveActivityAttributes = {
  sessionId: string;
  hostName: string;
  projectName: string;
};

export type SoloLabLiveActivityPhase = "running" | "approval" | "completed" | "failed";

export type SoloLabLiveActivityContentState = {
  title: string;
  phase: SoloLabLiveActivityPhase;
  stepText: string;
  completedSteps: number;
  totalSteps: number;
};

/** 附带在 APNs `aps` 同级 `sololab` 字段下的业务路由载荷，供锁屏快捷审批与点击深链跳转使用。 */
export type SoloLabNotificationData =
  | {
      kind: "permission";
      sessionId: string;
      cwd?: string;
      presetId?: string;
      requestId: string;
      allowOnceOptionId?: string;
      allowAlwaysOptionId?: string;
    }
  | {
      kind: "turnFinished";
      sessionId: string;
      cwd?: string;
      presetId?: string;
      outcome: "completed" | "failed";
    }
  | {
      kind: "test";
    };

/** 无状态云端推送中继（如自建 Cloudflare Worker）接收的转发信封。 */
export const remotePushRelayRequestSchema = z.object({
  environment: z.enum(["sandbox", "production"]),
  pushType: z.enum(["alert", "liveactivity"]),
  topic: z.string().trim().min(3).max(256),
  deviceToken: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{32,512}$/),
  priority: z.union([z.literal(5), z.literal(10)]),
  collapseId: z.string().trim().min(1).max(128).optional(),
  payload: z.record(z.string(), z.unknown()),
});

export type RemotePushRelayRequest = z.infer<typeof remotePushRelayRequestSchema>;

export type RemoteAgentInstanceSummary = {
  presetId: string;
  name: string;
  state: AgentConnectionState;
  reason?: string;
  installed: boolean;
  isDefault: boolean;
  initialConfigOptions?: SessionConfigOption[];
  initialModes?: SessionModeState;
};

export type RemoteProjectSummary = {
  path: string;
  name: string;
  pinned: boolean;
  branch?: string | null;
  repoName?: string | null;
  isWorktree?: boolean;
};

export type RemoteSessionSummary = {
  sessionId: string;
  presetId: string;
  cwd: string;
  title: string;
  updatedAt?: string | null;
  pinned: boolean;
  isRunning: boolean;
};

export type RemoteBootstrapResponse = {
  protocolVersion: number;
  hostName: string;
  scratchCwd: string;
  activePresetId: string;
  agents: RemoteAgentInstanceSummary[];
  projects: RemoteProjectSummary[];
  sessions: RemoteSessionSummary[];
  pendingPermissions: PendingPermission[];
};

export const remoteCreateSessionRequestSchema = z.object({
  cwd: z.string().trim().min(1).max(1024).optional(),
  presetId: z.string().trim().min(1).max(32).optional(),
});

export type RemoteCreateSessionRequest = z.infer<typeof remoteCreateSessionRequestSchema>;

export type RemoteCreateSessionResponse = {
  sessionId: string;
  cwd: string;
  presetId: string;
  snapshot: RemoteSessionSnapshot;
};

export const remoteOpenSessionRequestSchema = z.object({
  cwd: z.string().trim().min(1).max(1024),
  presetId: z.string().trim().min(1).max(32).optional(),
});

export type RemoteOpenSessionRequest = z.infer<typeof remoteOpenSessionRequestSchema>;

export type RemoteOpenSessionResponse = {
  snapshot: RemoteSessionSnapshot;
  pendingPermissions: PendingPermission[];
};

export const remotePromptRequestSchema = z.object({
  text: z.string().trim().min(1).max(100_000),
  presetId: z.string().trim().min(1).max(32).optional(),
  turnId: z.string().trim().min(1).max(128).optional(),
});

export type RemotePromptRequest = z.infer<typeof remotePromptRequestSchema>;

export type RemotePromptResponse = {
  accepted: true;
  turnId: string;
  stopReason?: StopReason;
};

export const remoteCancelRequestSchema = z.object({
  presetId: z.string().trim().min(1).max(32).optional(),
});

export type RemoteCancelRequest = z.infer<typeof remoteCancelRequestSchema>;

export const remoteSetConfigRequestSchema = z.object({
  configId: z.string().trim().min(1).max(128),
  value: z.union([z.string().max(256), z.boolean()]),
  presetId: z.string().trim().min(1).max(32).optional(),
});

export type RemoteSetConfigRequest = z.infer<typeof remoteSetConfigRequestSchema>;

export type RemoteSetConfigResponse = {
  configOptions: SessionConfigOption[];
};

export const remoteSetModeRequestSchema = z.object({
  modeId: z.string().trim().min(1).max(128),
  presetId: z.string().trim().min(1).max(32).optional(),
});

export type RemoteSetModeRequest = z.infer<typeof remoteSetModeRequestSchema>;

export const remotePermissionOutcomeSchema: z.ZodType<RequestPermissionOutcome> = z.union([
  z.object({ outcome: z.literal("cancelled") }),
  z.object({
    outcome: z.literal("selected"),
    optionId: z.string().trim().min(1).max(256),
  }),
]);

export const remoteRespondPermissionRequestSchema = z.object({
  outcome: remotePermissionOutcomeSchema,
});

export type RemoteRespondPermissionRequest = z.infer<typeof remoteRespondPermissionRequestSchema>;

export const remoteClientFrameSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("subscribe.session"),
    sessionId: z.string().trim().min(1).max(256),
    afterSeq: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal("unsubscribe.session"),
    sessionId: z.string().trim().min(1).max(256),
  }),
  z.object({
    type: z.literal("ping"),
    ts: z.number(),
  }),
]);

export type RemoteClientFrame = z.infer<typeof remoteClientFrameSchema>;

export type RemoteServerFrame =
  | {
      type: "hello";
      protocolVersion: number;
      hostName: string;
      agents: RemoteAgentInstanceSummary[];
      pendingPermissions: PendingPermission[];
    }
  | {
      type: "session.events";
      sessionId: string;
      events: Array<{ seq: number; event: RemoteSessionEvent }>;
    }
  | {
      type: "session.snapshot";
      sessionId: string;
      snapshot: RemoteSessionSnapshot;
    }
  | {
      type: "permission.requested";
      presetId?: string;
      permission: PendingPermission;
    }
  | {
      type: "permission.resolved";
      presetId?: string;
      requestId: string;
      sessionId: string;
      reason: "responded" | "cancelled" | "closed";
    }
  | {
      type: "agents.changed";
      agents: RemoteAgentInstanceSummary[];
    }
  | {
      type: "sessions.changed";
    }
  | {
      type: "pong";
      ts: number;
    };
