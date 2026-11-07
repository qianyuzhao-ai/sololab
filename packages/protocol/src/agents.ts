import { z } from "zod";

/**
 * 「关于你」、agent 目录、引导状态相关的 HTTP 接口。
 */

// ---------------------------------------------------------------------------
// 关于你（默认用户画像）
// ---------------------------------------------------------------------------

/** 所有 agent 默认读这一份。三项都可以空着。 */
export const UserProfile = z.object({
  /** 怎么称呼你 */
  name: z.string().trim().max(40),
  /** 职业、在做的事 */
  background: z.string().trim().max(2000),
  /** 回答长短、语气、常用的语言和工具 */
  preferences: z.string().trim().max(2000),
});
export type UserProfile = z.infer<typeof UserProfile>;

export const EMPTY_PROFILE: UserProfile = { name: "", background: "", preferences: "" };

// ---------------------------------------------------------------------------
// agent
// ---------------------------------------------------------------------------

/** agent 的颜色，对应 token 里的 agent-* 六种。 */
export const AgentColor = z.enum(["purple", "blue", "red", "orange", "green", "pink"]);
export type AgentColor = z.infer<typeof AgentColor>;

/** agent 用哪个 Provider 的哪个模型。 */
export const ModelRef = z.object({
  providerId: z.string().min(1),
  model: z.string().min(1).max(128),
});
export type ModelRef = z.infer<typeof ModelRef>;

/** 列表里的一个 agent。人格描述这类详情不在列表里返回。 */
export const AgentView = z.object({
  id: z.string(),
  name: z.string(),
  color: AgentColor,
  /** 是不是当前的主 agent。只看 UserDO 里的指针，agent 自己不存。 */
  isPrimary: z.boolean(),
  /** 什么时候置顶的（毫秒时间戳），没置顶是 null。可以置顶好几个，按这个时间排先后。 */
  pinnedAt: z.number().int().nullable(),
  createdAt: z.number().int(),
});
export type AgentView = z.infer<typeof AgentView>;

/** PUT /api/agents/:agentId/pin：置顶或取消置顶。返回改完的 AgentView。 */
export const PinAgentRequest = z.object({ pinned: z.boolean() });
export type PinAgentRequest = z.infer<typeof PinAgentRequest>;

export const AgentListResponse = z.object({ agents: z.array(AgentView) });
export type AgentListResponse = z.infer<typeof AgentListResponse>;

/** 一个 agent 的详情：列表里的字段，加上人格描述、模型、单独的「关于你」。 */
export const AgentDetail = AgentView.extend({
  persona: z.string(),
  /** 还没配置好（创建时第二步失败）是 null。 */
  model: ModelRef.nullable(),
  /** 单独写给这个 agent 的「关于你」。null 表示用默认的那份（整份替换，不合并）。 */
  profileOverride: UserProfile.nullable(),
  /** 这个 agent 能用的 MCP 连接（设置 → 自定义里接的）。 */
  mcpIds: z.array(z.string()),
  skillIds: z.array(z.uuid()).optional(),
  localMcpIds: z.array(z.uuid()).optional(),
});
export type AgentDetail = z.infer<typeof AgentDetail>;

/** 新建 agent。第一个自动成为主 agent。 */
export const CreateAgentRequest = z.object({
  name: z.string().trim().min(1).max(24),
  color: AgentColor,
  /** 人格描述，会写进它的系统提示词。 */
  persona: z.string().trim().max(2000),
  model: ModelRef,
  /** 单独的「关于你」。不传或 null 就用默认的。 */
  profileOverride: UserProfile.nullable().optional(),
  /** 给它哪些 MCP 的使用权限。不传就是一个都不给。 */
  mcpIds: z.array(z.string().min(1).max(128)).max(100).optional(),
  skillIds: z.array(z.uuid()).max(100).optional(),
  localMcpIds: z.array(z.uuid()).max(100).optional(),
});
export type CreateAgentRequest = z.infer<typeof CreateAgentRequest>;

/** 修改 agent：整份替换。profileOverride 传 null 就是恢复用默认的；mcpIds 传空数组就是全部收回。 */
export const UpdateAgentRequest = CreateAgentRequest.extend({
  profileOverride: UserProfile.nullable(),
  /** MCP 使用权限也整份替换。 */
  mcpIds: z.array(z.string().min(1).max(128)).max(100),
});
export type UpdateAgentRequest = z.infer<typeof UpdateAgentRequest>;

// ---------------------------------------------------------------------------
// 当前用户 + 引导状态
// ---------------------------------------------------------------------------

/**
 * 引导做到哪了。不单独存标记，全是从数据算出来的：
 * 有主 agent 就算做完了。「关于你」可以跳过，不算条件。
 */
export const OnboardingState = z.object({
  hasProvider: z.boolean(),
  hasProfile: z.boolean(),
  primaryAgentId: z.string().nullable(),
});
export type OnboardingState = z.infer<typeof OnboardingState>;

export const MeResponse = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string() }),
  onboarding: OnboardingState,
});
export type MeResponse = z.infer<typeof MeResponse>;

/** POST /api/ws-ticket：App 连 WebSocket 前换的票据，放在地址的 ticket 参数里。 */
export const SocketTicketResponse = z.object({
  ticket: z.string().min(1),
  /** 过期时间（毫秒时间戳）。 */
  expiresAt: z.number().int(),
});
export type SocketTicketResponse = z.infer<typeof SocketTicketResponse>;
