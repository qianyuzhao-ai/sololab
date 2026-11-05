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
  McpListResponse,
  McpView,
  MeResponse,
  ModelPrice,
  PriceListResponse,
  ProviderListResponse,
  ProviderView,
  type SaveModelPrice,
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
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ApiError(res.status, data.message ?? `请求失败（${res.status}）`);
  }
  if (!schema) return undefined as T;
  return schema.parse(await res.json());
}

const TestedProvider = z.object({ provider: ProviderView, result: TestProviderResponse });

const mcpPath = (agentId: string, id?: string) =>
  `/api/agents/${encodeURIComponent(agentId)}/mcp${id ? `/${encodeURIComponent(id)}` : ""}`;
export const mcpApi = {
  list: (agentId: string) => request("GET", mcpPath(agentId), McpListResponse),
  create: (agentId: string, body: CreateMcpRequest) =>
    request("POST", mcpPath(agentId), McpView, body),
  update: (agentId: string, id: string, body: UpdateMcpRequest) =>
    request("PUT", mcpPath(agentId, id), McpView, body),
  toggle: (agentId: string, id: string, enabled: boolean) =>
    request("PATCH", mcpPath(agentId, id), McpView, { enabled }),
  remove: (agentId: string, id: string) => request("DELETE", mcpPath(agentId, id), null),
  test: (agentId: string, id: string) =>
    request("POST", `${mcpPath(agentId, id)}/test`, McpView, {}),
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
};
