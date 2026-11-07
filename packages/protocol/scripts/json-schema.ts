import { z } from "zod";
import {
  AgentDetail,
  AgentListResponse,
  AgentView,
  CreateAgentRequest,
  MeResponse,
  PinAgentRequest,
  SocketTicketResponse,
  UpdateAgentRequest,
  UserProfile,
} from "../src/agents.ts";
import { LocalMcpListResponse } from "../src/devices.ts";
import {
  CreateMcpRequest,
  McpListResponse,
  McpOAuthStartResponse,
  McpView,
  ToggleMcpRequest,
  UpdateMcpRequest,
} from "../src/mcp.ts";
import { MemoryId, MemoryListQuery, MemoryListResponse, MemoryView } from "../src/memory.ts";
import { ClientMessage, ServerMessage } from "../src/messages.ts";
import {
  ModelVerification,
  ProviderModel,
  SaveProviderModel,
  VerifyProviderModel,
} from "../src/provider-models.ts";
import {
  CreateProviderRequest,
  ProviderListResponse,
  ProviderView,
  TestProviderRequest,
  TestProviderResponse,
  UpdateProviderRequest,
} from "../src/providers.ts";
import {
  SaveSkillRequest,
  SkillDetail,
  SkillListResponse,
  SkillView,
  ToggleSkillRequest,
} from "../src/skills.ts";
import { TaskView } from "../src/tasks.ts";
import {
  AgentBudget,
  BudgetResponse,
  PriceListResponse,
  SaveModelPrice,
  UsageQuery,
  UsageResponse,
} from "../src/usage.ts";
import { PROTOCOL_VERSION } from "../src/version.ts";

/** 生成完整的 JSON Schema 文本（带末尾换行）。导出脚本和测试共用。 */
export function buildJsonSchema(): string {
  const schema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "SoloLab Protocol",
    description: "由 packages/protocol 自动生成，不要手改。",
    "x-protocol-version": PROTOCOL_VERSION,
    $defs: {
      // io: "input" 描述"能接受什么"，不会给对象加 additionalProperties: false。
      // 这样 Swift 端照着生成的代码也能容忍新加的字段，跟 TS 端行为一致。
      ClientMessage: z.toJSONSchema(ClientMessage, { io: "input" }),
      ServerMessage: z.toJSONSchema(ServerMessage, { io: "input" }),
      ProviderModel: z.toJSONSchema(ProviderModel, { io: "input" }),
      SaveProviderModel: z.toJSONSchema(SaveProviderModel, { io: "input" }),
      ModelVerification: z.toJSONSchema(ModelVerification, { io: "input" }),
      VerifyProviderModel: z.toJSONSchema(VerifyProviderModel, { io: "input" }),
      // HTTP 接口
      ProviderView: z.toJSONSchema(ProviderView, { io: "input" }),
      ProviderListResponse: z.toJSONSchema(ProviderListResponse, { io: "input" }),
      CreateProviderRequest: z.toJSONSchema(CreateProviderRequest, { io: "input" }),
      UpdateProviderRequest: z.toJSONSchema(UpdateProviderRequest, { io: "input" }),
      TestProviderRequest: z.toJSONSchema(TestProviderRequest, { io: "input" }),
      TestProviderResponse: z.toJSONSchema(TestProviderResponse, { io: "input" }),
      MeResponse: z.toJSONSchema(MeResponse, { io: "input" }),
      SocketTicketResponse: z.toJSONSchema(SocketTicketResponse, { io: "input" }),
      UserProfile: z.toJSONSchema(UserProfile, { io: "input" }),
      AgentView: z.toJSONSchema(AgentView, { io: "input" }),
      AgentListResponse: z.toJSONSchema(AgentListResponse, { io: "input" }),
      AgentDetail: z.toJSONSchema(AgentDetail, { io: "input" }),
      CreateAgentRequest: z.toJSONSchema(CreateAgentRequest, { io: "input" }),
      PinAgentRequest: z.toJSONSchema(PinAgentRequest, { io: "input" }),
      UpdateAgentRequest: z.toJSONSchema(UpdateAgentRequest, { io: "input" }),
      SaveSkillRequest: z.toJSONSchema(SaveSkillRequest, { io: "input" }),
      ToggleSkillRequest: z.toJSONSchema(ToggleSkillRequest, { io: "input" }),
      SkillDetail: z.toJSONSchema(SkillDetail, { io: "input" }),
      SkillListResponse: z.toJSONSchema(SkillListResponse, { io: "input" }),
      SkillView: z.toJSONSchema(SkillView, { io: "input" }),
      TaskView: z.toJSONSchema(TaskView, { io: "input" }),
      CreateMcpRequest: z.toJSONSchema(CreateMcpRequest, { io: "input" }),
      UpdateMcpRequest: z.toJSONSchema(UpdateMcpRequest, { io: "input" }),
      ToggleMcpRequest: z.toJSONSchema(ToggleMcpRequest, { io: "input" }),
      McpView: z.toJSONSchema(McpView, { io: "input" }),
      McpListResponse: z.toJSONSchema(McpListResponse, { io: "input" }),
      LocalMcpListResponse: z.toJSONSchema(LocalMcpListResponse, { io: "input" }),
      McpOAuthStartResponse: z.toJSONSchema(McpOAuthStartResponse, { io: "input" }),
      MemoryId: z.toJSONSchema(MemoryId, { io: "input" }),
      MemoryListQuery: z.toJSONSchema(MemoryListQuery, { io: "input" }),
      MemoryView: z.toJSONSchema(MemoryView, { io: "input" }),
      MemoryListResponse: z.toJSONSchema(MemoryListResponse, { io: "input" }),
      AgentBudget: z.toJSONSchema(AgentBudget, { io: "input" }),
      BudgetResponse: z.toJSONSchema(BudgetResponse, { io: "input" }),
      PriceListResponse: z.toJSONSchema(PriceListResponse, { io: "input" }),
      SaveModelPrice: z.toJSONSchema(SaveModelPrice, { io: "input" }),
      UsageQuery: z.toJSONSchema(UsageQuery, { io: "input" }),
      UsageResponse: z.toJSONSchema(UsageResponse, { io: "input" }),
    },
  };
  return `${JSON.stringify(schema, null, 2)}\n`;
}
