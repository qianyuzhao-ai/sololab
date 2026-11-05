import { z } from "zod";
import { ModelVerification, ProviderModel } from "./provider-models.ts";

/**
 * Provider 相关的 HTTP 接口：请求和返回的格式。
 * 服务端和各端客户端都用这一份定义，iOS 从导出的 JSON Schema 生成代码。
 *
 * 任何返回里都没有明文 API Key，只有 keyHint（比如 "sk-…abcd"）。
 */

/** 厂商类型。openai_compatible 就是中转站，需要自己填 Base URL。 */
export const ProviderKind = z.enum(["deepseek", "openai", "anthropic", "openai_compatible"]);
export type ProviderKind = z.infer<typeof ProviderKind>;

/** 最近一次测试连接的结果。还没测过是 unknown。 */
export const ProviderStatus = z.enum(["ok", "failed", "unknown"]);
export type ProviderStatus = z.infer<typeof ProviderStatus>;

/** 测试连接失败的原因。 */
export const ProviderErrorCode = z.enum([
  /** Key 不对或没权限（401 / 403） */
  "unauthorized",
  /** 地址连不上、超时 */
  "unreachable",
  /** 地址通了，但返回的不是模型列表 */
  "bad_response",
  /** Base URL 格式不对（必须是 https） */
  "bad_base_url",
]);
export type ProviderErrorCode = z.infer<typeof ProviderErrorCode>;

const ApiKey = z.string().trim().min(8).max(512);
const BaseUrl = z.string().trim().max(512);
const ProviderName = z.string().trim().min(1).max(40);
const ModelId = z.string().min(1).max(128);

/** 返回给客户端的一个 Provider。 */
export const ProviderView = z.object({
  id: z.string(),
  kind: ProviderKind,
  name: z.string(),
  /** 只有中转站有；官方厂商是 null。 */
  baseUrl: z.string().nullable(),
  /** Key 的提示，比如 "sk-…abcd"。明文永远不返回。 */
  keyHint: z.string(),
  /** 最近一次测试连接拿到的模型列表。 */
  models: z.array(ModelId),
  modelDetails: z.array(ProviderModel).optional(),
  modelChecks: z.array(ModelVerification).optional(),
  defaultModel: ModelId.nullable(),
  agentCount: z.number().int().nonnegative().optional(),
  isDefault: z.boolean(),
  status: ProviderStatus,
  /** 最近一次测试失败的原因，成功或没测过时是 null。 */
  lastError: ProviderErrorCode.nullable(),
  /** 毫秒时间戳 */
  createdAt: z.number().int(),
});
export type ProviderView = z.infer<typeof ProviderView>;

export const ProviderListResponse = z.object({ providers: z.array(ProviderView) });
export type ProviderListResponse = z.infer<typeof ProviderListResponse>;

/** 新加一个 Provider。中转站必须带 baseUrl；名称不填就用厂商名。 */
export const CreateProviderRequest = z
  .object({
    kind: ProviderKind,
    name: ProviderName.optional(),
    baseUrl: BaseUrl.optional(),
    apiKey: ApiKey,
    defaultModel: ModelId.optional(),
  })
  .refine((v) => v.kind !== "openai_compatible" || !!v.baseUrl, {
    message: "中转站需要填 Base URL",
    path: ["baseUrl"],
  });
export type CreateProviderRequest = z.infer<typeof CreateProviderRequest>;

/** 改一个 Provider。只传要改的字段；apiKey 不传就保持原来的。 */
export const UpdateProviderRequest = z.object({
  name: ProviderName.optional(),
  baseUrl: BaseUrl.optional(),
  apiKey: ApiKey.optional(),
  defaultModel: ModelId.nullable().optional(),
  /** 只能设成 true；想取消默认，就把别的设成默认。 */
  isDefault: z.literal(true).optional(),
});
export type UpdateProviderRequest = z.infer<typeof UpdateProviderRequest>;

/** 测试一份还没保存的配置（引导页、添加弹窗里用）。 */
export const TestProviderRequest = z
  .object({ kind: ProviderKind, baseUrl: BaseUrl.optional(), apiKey: ApiKey })
  .refine((v) => v.kind !== "openai_compatible" || !!v.baseUrl, {
    message: "中转站需要填 Base URL",
    path: ["baseUrl"],
  });
export type TestProviderRequest = z.infer<typeof TestProviderRequest>;

export const TestProviderResponse = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    models: z.array(ModelId),
    modelDetails: z.array(ProviderModel).optional(),
  }),
  z.object({
    ok: z.literal(false),
    error: ProviderErrorCode,
    /** 给人看的说明，比如「服务返回 401」。 */
    detail: z.string(),
  }),
]);
export type TestProviderResponse = z.infer<typeof TestProviderResponse>;
