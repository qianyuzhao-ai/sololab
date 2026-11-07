/**
 * 调自家接口的小工具。会话在 cookie 里，浏览器自动带上，这里不用管登录。
 * 请求和返回的格式都来自 @sololab/protocol，跟服务端是同一份定义。
 */
import {
  type AgentBudget,
  AgentDetail,
  AgentListResponse,
  AgentView,
  BudgetResponse,
  type CreateAgentRequest,
  type CreateMcpRequest,
  type CreateProviderRequest,
  LocalMcpListResponse,
  McpListResponse,
  McpOAuthStartResponse,
  McpView,
  MemoryListResponse,
  MeResponse,
  ModelPrice,
  ModelVerification,
  type PinAgentRequest,
  PriceListResponse,
  ProviderListResponse,
  ProviderView,
  type SaveModelPrice,
  type SaveProviderModel,
  SkillDetail,
  SkillListResponse,
  TaskView,
  type TestProviderRequest,
  TestProviderResponse,
  type UpdateAgentRequest,
  type UpdateMcpRequest,
  type UpdateProviderRequest,
  type UsageQuery,
  UsageResponse,
  UserProfile,
} from "@sololab/protocol";
import { z } from "zod";
import { apiUrl, authHeaders } from "./platform.ts";

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  method: string,
  path: string,
  schema: z.ZodType<T> | null,
  body?: unknown,
): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method,
    headers: {
      ...(await authHeaders()),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ApiError(res.status, data.message ?? `请求失败（${res.status}）`);
  }
  if (!schema) return undefined as T;
  return schema.parse(await res.json());
}

export const localMcpApi = {
  list: () => request("GET", "/api/local-mcp", LocalMcpListResponse),
};

export const skillApi = {
  list: () => request("GET", "/api/skills", SkillListResponse),
  get: (id: string) => request("GET", `/api/skills/${id}`, SkillDetail),
  save: (markdown: string, id?: string) =>
    request(id ? "PUT" : "POST", id ? `/api/skills/${id}` : "/api/skills", SkillDetail, {
      markdown,
    }),
  toggle: (id: string, enabled: boolean) =>
    request("PATCH", `/api/skills/${id}`, SkillDetail, { enabled }),
  remove: (id: string) => request("DELETE", `/api/skills/${id}`, null),
};

export const memoryApi = {
  list: (agentId: string, before?: number) =>
    request(
      "GET",
      `/api/agents/${agentId}/memories${before ? `?before=${before}` : ""}`,
      MemoryListResponse,
    ),
  remove: (agentId: string, id?: string) =>
    request("DELETE", `/api/agents/${agentId}/memories${id ? `/${id}` : ""}`, null),
};

const TestedProvider = z.object({ provider: ProviderView, result: TestProviderResponse });

/** MCP 连接归整个应用（设置 → 自定义）。agent 能用哪些，跟着 agent 保存（mcpIds）。 */
const mcpPath = (id?: string) => `/api/mcp${id ? `/${encodeURIComponent(id)}` : ""}`;
export const mcpApi = {
  list: () => request("GET", mcpPath(), McpListResponse),
  create: (body: CreateMcpRequest) => request("POST", mcpPath(), McpView, body),
  update: (id: string, body: UpdateMcpRequest) => request("PUT", mcpPath(id), McpView, body),
  toggle: (id: string, enabled: boolean) => request("PATCH", mcpPath(id), McpView, { enabled }),
  remove: (id: string) => request("DELETE", mcpPath(id), null),
  test: (id: string) => request("POST", `${mcpPath(id)}/test`, McpView, {}),
  startOAuth: (id: string) => request("POST", `${mcpPath(id)}/oauth/start`, McpOAuthStartResponse),
};

export const usageApi = {
  report: (query: UsageQuery) =>
    request(
      "GET",
      `/api/usage?${new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string"))}`,
      UsageResponse,
    ),
  prices: (providerId: string) =>
    request("GET", `/api/providers/${encodeURIComponent(providerId)}/prices`, PriceListResponse),
  savePrice: (providerId: string, price: SaveModelPrice) =>
    request("PUT", `/api/providers/${encodeURIComponent(providerId)}/prices`, ModelPrice, price),
  resetPrice: (providerId: string, model: string) =>
    request(
      "DELETE",
      `/api/providers/${encodeURIComponent(providerId)}/prices?${new URLSearchParams({ model })}`,
      null,
    ),
  budget: (agentId: string) =>
    request("GET", `/api/agents/${encodeURIComponent(agentId)}/budget`, BudgetResponse),
  saveBudget: (agentId: string, budget: AgentBudget) =>
    request("PUT", `/api/agents/${encodeURIComponent(agentId)}/budget`, BudgetResponse, budget),
};

export const providersApi = {
  list: () => request("GET", "/api/providers", ProviderListResponse).then((r) => r.providers),
  create: (body: CreateProviderRequest) => request("POST", "/api/providers", ProviderView, body),
  update: (id: string, body: UpdateProviderRequest) =>
    request("PATCH", `/api/providers/${id}`, ProviderView, body),
  remove: (id: string) => request("DELETE", `/api/providers/${id}`, null),
  /** 测一个已保存的，服务端会顺便更新它的状态和模型列表。 */
  test: (id: string) => request("POST", `/api/providers/${id}/test`, TestedProvider),
  /** 测一份还没保存的配置。 */
  verifyModel: (id: string, model: string) =>
    request("POST", `/api/providers/${encodeURIComponent(id)}/verify-model`, ModelVerification, {
      model,
    }),
  saveModel: (id: string, body: SaveProviderModel) =>
    request("PUT", `/api/providers/${encodeURIComponent(id)}/models`, ProviderView, body),
  testDraft: (body: TestProviderRequest) =>
    request("POST", "/api/providers/test", TestProviderResponse, body),
};

export const accountApi = {
  task: (agentId: string, taskId: string) =>
    request(
      "GET",
      `/api/agents/${encodeURIComponent(agentId)}/tasks/${encodeURIComponent(taskId)}`,
      TaskView,
    ),
  /** 当前用户和引导状态。 */
  me: () => request("GET", "/api/me", MeResponse),
  profile: () => request("GET", "/api/profile", UserProfile),
  saveProfile: (body: UserProfile) => request("PUT", "/api/profile", UserProfile, body),
  agents: () => request("GET", "/api/agents", AgentListResponse).then((r) => r.agents),
  agent: (id: string) => request("GET", `/api/agents/${id}`, AgentDetail),
  createAgent: (body: CreateAgentRequest) => request("POST", "/api/agents", AgentView, body),
  updateAgent: (id: string, body: UpdateAgentRequest) =>
    request("PUT", `/api/agents/${id}`, AgentDetail, body),
  deleteAgent: (id: string) => request("DELETE", `/api/agents/${id}`, null),
  /** 置顶或取消置顶。可以置顶好几个。 */
  pinAgent: (id: string, pinned: boolean) =>
    request("PUT", `/api/agents/${id}/pin`, AgentView, { pinned } satisfies PinAgentRequest),
};
