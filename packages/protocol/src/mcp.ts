import { z } from "zod";

const Header = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9!#$%&'*+.^_`|~-]+$/),
  value: z
    .string()
    .trim()
    .min(1)
    .max(8192)
    .refine((v) => !/[\r\n]/.test(v), "请求头不能包含换行"),
});
const reserved = new Set([
  "host",
  "content-type",
  "content-length",
  "accept",
  "connection",
  "origin",
  "mcp-session-id",
  "mcp-protocol-version",
  "transfer-encoding",
]);
export const McpAuth = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z
    .object({
      type: z.literal("oauth"),
      clientId: z.string().trim().min(1).max(512).optional(),
      clientSecret: z.string().min(1).max(8192).optional(),
      issuer: z.string().trim().url().max(2048).optional(),
    })
    .refine((value) => !value.clientSecret || !!(value.clientId && value.issuer), {
      message: "使用 Client Secret 时，请填写 Client ID 和授权服务器 Issuer",
    }),
  z.object({
    type: z.literal("bearer"),
    token: z
      .string()
      .trim()
      .min(8)
      .max(8192)
      .regex(/^\S+$/, "只填写 Token 本身，不包含 Bearer 或空白"),
  }),
  z.object({
    type: z.literal("headers"),
    headers: z
      .array(Header)
      .min(1)
      .max(12)
      .refine(
        (headers) => headers.every((h) => !reserved.has(h.name.toLowerCase())),
        "不能覆盖 MCP 协议请求头",
      )
      .refine(
        (headers) => new Set(headers.map((h) => h.name.toLowerCase())).size === headers.length,
        "请求头名称不能重复",
      ),
  }),
]);
export type McpAuth = z.infer<typeof McpAuth>;
const Fields = {
  name: z.string().trim().min(1).max(40),
  url: z.string().trim().url().max(2048),
  transport: z.enum(["http", "sse"]),
  enabled: z.boolean(),
};
export const CreateMcpRequest = z.object({ ...Fields, auth: McpAuth });
export type CreateMcpRequest = z.infer<typeof CreateMcpRequest>;
export const UpdateMcpRequest = z.object({ ...Fields, auth: McpAuth.optional() });
export type UpdateMcpRequest = z.infer<typeof UpdateMcpRequest>;
export const ToggleMcpRequest = z.object({ enabled: z.boolean() });
export const McpToolView = z.object({
  name: z.string().max(256),
  description: z.string().max(1000),
});
export type McpToolView = z.infer<typeof McpToolView>;
/**
 * 一个 MCP 连接。连接归整个应用（设置 → 自定义），agent 只拿使用权限：
 * agentIds 是被授权可以用它的 agent。默认谁都没有。
 */
export const McpView = z.object({
  ...Fields,
  id: z.string(),
  agentIds: z.array(z.string()),
  authType: z.enum(["none", "bearer", "headers", "oauth"]),
  credentialHint: z.string(),
  oauth: z
    .object({
      status: z.enum(["unauthorized", "authorized", "reauthorize"]),
      expiresAt: z.number().int().nullable(),
    })
    .optional(),
  status: z.enum(["untested", "ready", "failed"]),
  tools: z.array(McpToolView),
  error: z.string().nullable(),
  checkedAt: z.number().int().nullable(),
  version: z.number().int().positive(),
});
export type McpView = z.infer<typeof McpView>;
export const McpListResponse = z.object({ connections: z.array(McpView) });
export type McpListResponse = z.infer<typeof McpListResponse>;

export const McpOAuthStartResponse = z.object({ authorizationUrl: z.url() });
