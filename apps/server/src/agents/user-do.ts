import type { LocalCall } from "@sololab/protocol";
/**
 * UserDO：每个用户一个 Durable Object，名字就是用户 id。
 *
 * 现在放：Provider 配置（API Key 用信封加密存）、「关于你」、agent 目录、主 agent 指针、
 * 每个 agent 的状态（侧栏用）、委派任务（Task，唯一的事实来源）。以后放：用量汇总。
 *
 * Worker 通过 RPC 调这里的方法。解密 Key 只在这个 DO 里发生，明文不出服务端。
 *
 * 客户端还会连一条 WebSocket 上来（GET /api/me/ws），收全局事件：
 * 某个 agent 开始 / 结束回复（user.activity）、某类数据变了（user.changed）、任务变了（user.task）。
 */
import {
  type AgentActivity,
  type AgentBudget,
  type AgentView,
  type BudgetResponse,
  type ChangeTopic,
  type ChatError,
  type CreateAgentRequest,
  type CreateMcpRequest,
  type CreateProviderRequest,
  encodeMessage,
  type McpToolView,
  type McpView,
  type ModelPrice,
  type ModelVerification,
  type OnboardingState,
  type ProviderView,
  type SaveModelPrice,
  type SaveProviderModel,
  type ServerMessage,
  type TaskEventKind,
  type TaskView,
  type TestProviderResponse,
  type UpdateAgentRequest,
  type UpdateMcpRequest,
  type UpdateProviderRequest,
  type UsageQuery,
  type UsageRecord,
  type UsageResponse,
  type UserProfile,
} from "@sololab/protocol";
import {
  Agent,
  type AgentStaticOptions,
  type Connection,
  type ConnectionContext,
  getAgentByName,
  type WSMessage,
} from "agents";
import { generateText } from "ai";
import { createLanguageModel } from "../chat/model.ts";
import { DESKTOP_ORIGIN } from "../client-origin.ts";
import { importMasterKey } from "../crypto/envelope.ts";
import { LOCAL_OFFLINE, LocalBridge } from "../local-mcp/bridge.ts";
import { LocalMcpStore } from "../local-mcp/store.ts";
import { openMcp } from "../mcp/client.ts";
import { AUTHORIZE_FIRST, REAUTHORIZE, runOAuth } from "../mcp/oauth.ts";
import { mcpError } from "../mcp/security.ts";
import { McpStore, type McpTarget } from "../mcp/store.ts";
import { McpInputError } from "../mcp/url.ts";
import { agentObjectName } from "../names.ts";
import {
  handleClientFrame,
  INITIAL_SESSION,
  readProtocolPolicy,
  type SessionState,
} from "../protocol/session.ts";
import { checkProvider, type ProviderTarget } from "../providers/check.ts";
import { ProviderInputError, ProviderStore } from "../providers/store.ts";
import { parseSkill } from "../skills/parse.ts";
import { SkillStore } from "../skills/store.ts";
import { type TaskResult, TaskStore } from "../tasks/store.ts";
import type { AgentRole, AgentSummary } from "../tools/index.ts";
import { budgetReason } from "../usage/budget.ts";
import type { UsagePermit } from "../usage/meter.ts";
import { UsageStore } from "../usage/store.ts";
import { AccountStore } from "./account-store.ts";
import type { AgentDO } from "./agent-do.ts";

/** 有任务在跑时，多久检查一次有没有卡住的（秒）。 */
const TIMEOUT_CHECK_SECONDS = 60;

/** 用户输入有问题时的返回。错误类型过不了 RPC，所以改成普通对象。 */
export type InputError = { inputError: string };

export class UserDO extends Agent<Env> {
  static override options: AgentStaticOptions = { sendIdentityOnConnect: false };

  private store?: ProviderStore;
  private account?: AccountStore;
  private taskStore?: TaskStore;
  private usageStore?: UsageStore;
  private mcpStore?: McpStore;

  private skillStore?: SkillStore;

  private skills(): SkillStore {
    this.skillStore ??= new SkillStore(this.sql.bind(this));
    return this.skillStore;
  }

  listSkills() {
    return this.skills().list();
  }

  getSkill(id: string) {
    return this.skills().get(id);
  }

  saveSkill(markdown: string, id?: string) {
    let draft: ReturnType<typeof parseSkill>;
    try {
      draft = parseSkill(markdown);
    } catch (error) {
      return { inputError: error instanceof Error ? error.message : "Skill 格式不正确" };
    }
    const saved = this.skills().save(draft, id);
    if (saved && !("inputError" in saved)) this.changed("agents");
    return saved;
  }

  toggleSkill(id: string, enabled: boolean) {
    const result = this.skills().toggle(id, enabled);
    if (result) this.changed("agents");
    return result;
  }

  removeSkill(id: string): boolean {
    const result = this.ctx.storage.transactionSync(() => this.skills().remove(id));
    if (result) this.changed("agents");
    return result;
  }

  agentSkillIds(agentId: string) {
    return this.skills().idsFor(agentId);
  }

  skillCatalog(agentId: string) {
    return this.skills().catalog(agentId);
  }

  loadSkill(agentId: string, name: string) {
    return this.skills().load(agentId, name);
  }

  private checkSkillIds(ids?: string[]): InputError | undefined {
    if (ids?.some((id) => !this.skills().get(id))) return { inputError: "选的 Skill 不存在" };
  }

  private localStore?: LocalMcpStore;
  private localBridge = new LocalBridge();

  private localMcp(): LocalMcpStore {
    this.localStore ??= new LocalMcpStore(this.sql.bind(this));
    return this.localStore;
  }

  private localConnection(deviceId: string) {
    return [...this.getConnections<SessionState>()].find(
      (connection) =>
        connection.readyState === 1 &&
        connection.state?.phase === "ready" &&
        connection.state.deviceId === deviceId &&
        connection.state.deviceSynced,
    );
  }

  listLocalMcp() {
    return this.localMcp()
      .list()
      .map((server) => ({ ...server, online: !!this.localConnection(server.deviceId) }));
  }

  agentLocalMcpIds(agentId: string) {
    return this.localMcp().idsFor(agentId);
  }

  localMcpTargets(agentId: string) {
    return this.accounts().getAgent(agentId) ? this.localMcp().targets(agentId) : [];
  }

  async callLocalTool(
    agentId: string,
    input: Pick<LocalCall, "callId" | "serverId" | "revision" | "tool" | "args">,
  ) {
    const agent = this.accounts().getAgent(agentId);
    const target = this.localMcp()
      .targets(agentId)
      .find((server) => server.id === input.serverId && server.revision === input.revision);
    const tool = target?.tools.find((candidate) => candidate.name === input.tool);
    if (!agent || !target || !tool)
      return { ok: false as const, error: "本机 MCP 工具已停用、更新或未授权" };
    const connection = this.localConnection(target.deviceId);
    if (!connection) return { ok: false as const, error: LOCAL_OFFLINE };
    if (JSON.stringify(input.args).length > 65_536)
      return { ok: false as const, error: "本机工具参数过长" };
    return this.keepAliveWhile(() =>
      this.localBridge.call(connection.id, (message) => connection.send(encodeMessage(message)), {
        ...input,
        type: "local.call",
        agentName: agent.name,
        confirm: tool.confirm,
      }),
    );
  }

  cancelLocalTool(callId: string): void {
    this.localBridge.cancel(callId);
  }

  private mcpConfigs(): McpStore {
    this.mcpStore ??= new McpStore(
      this.sql.bind(this),
      () => this.providers().encryptionKey(),
      this.env.ENVIRONMENT === "local",
    );
    return this.mcpStore;
  }
  // ---- MCP：连接归整个应用（设置 → 自定义），agent 只拿使用权限 ----

  async listMcp(): Promise<McpView[]> {
    return this.mcpConfigs().list();
  }
  async createMcp(input: CreateMcpRequest): Promise<McpView | InputError> {
    return this.catchInput(async () => {
      const created = await this.mcpConfigs().create(input);
      this.changed("mcp");
      return created;
    });
  }
  async updateMcp(id: string, input: UpdateMcpRequest): Promise<McpView | InputError | null> {
    return this.catchInput(async () => {
      const saved = await this.mcpConfigs().update(id, input);
      if (saved) this.changed("mcp");
      return saved;
    });
  }
  async toggleMcp(id: string, enabled: boolean): Promise<McpView | null> {
    const saved = this.mcpConfigs().toggle(id, enabled);
    if (saved) this.changed("mcp");
    return saved;
  }
  /** 删连接，所有 agent 对它的权限一起删。有 agent 受影响时也推 agents（它们详情里的 mcpIds 变了）。 */
  async deleteMcp(id: string): Promise<boolean> {
    const { removed, agentCount } = this.mcpConfigs().remove(id);
    if (removed) {
      this.changed("mcp");
      if (agentCount > 0) this.changed("agents");
    }
    return removed;
  }
  async startMcpOAuth(id: string, state: string, redirectUri: string) {
    const store = this.mcpConfigs();
    const current = await store.oauthData(id);
    if (!current) return { inputError: "找不到这个 OAuth 连接" };
    try {
      const data = {
        redirectUri,
        client: current.data?.client,
        authorizationServer: current.data?.authorizationServer,
      };
      const result = await runOAuth({
        url: current.view.url,
        config: current.config,
        data,
        state,
        local: this.env.ENVIRONMENT === "local",
      });
      if (
        !result.authorizationUrl ||
        !(await store.saveOAuthPending(id, current.view.version, state, data))
      ) {
        return { inputError: "连接已更新，请重新授权" };
      }
      return { authorizationUrl: result.authorizationUrl };
    } catch (error) {
      return { inputError: mcpError(error) };
    }
  }

  async completeMcpOAuth(
    id: string,
    state: string,
    code: string,
    issuer?: string,
  ): Promise<boolean> {
    const store = this.mcpConfigs();
    const current = await store.oauthData(id, state);
    if (!current?.data) return false;
    const result = await runOAuth({
      url: current.view.url,
      config: current.config,
      data: current.data,
      state,
      code,
      issuer,
      local: this.env.ENVIRONMENT === "local",
    });
    if (
      !result.authorized ||
      !(await store.finishOAuth(id, current.view.version, state, current.data))
    )
      return false;
    this.changed("mcp");
    return true;
  }

  private oauthRefreshes = new Map<string, Promise<void>>();

  async mcpAccessToken(
    id: string,
    version: number,
    rejected?: string,
    agentId?: string,
    final = false,
  ): Promise<{ token: string } | { error: string }> {
    const store = this.mcpConfigs();
    const allowed = () =>
      agentId
        ? this.mcpAllowed(agentId, id, version)
        : Promise.resolve(store.get(id)?.version === version);
    if (!(await allowed())) return { error: "MCP 连接已更新，请重新发起请求" };
    let current = await store.oauthData(id);
    if (current?.view.oauth?.status !== "authorized" || !current.data?.tokens) {
      return {
        error: current?.view.oauth?.status === "reauthorize" ? REAUTHORIZE : AUTHORIZE_FIRST,
      };
    }
    if (final) {
      if (
        rejected === current.data.tokens.access_token &&
        current.cipher &&
        (await store.refreshOAuth(id, version, current.cipher, null))
      )
        this.changed("mcp");
      return { error: REAUTHORIZE };
    }
    const expiresAt = current.data.expiresAt;
    if (
      rejected === current.data.tokens.access_token ||
      (expiresAt != null && expiresAt <= Date.now() + 30_000)
    ) {
      const refreshKey = current.cipher;
      if (!refreshKey) return { error: REAUTHORIZE };
      let refresh = this.oauthRefreshes.get(refreshKey);
      if (!refresh) {
        const { data, view, config } = current;
        refresh = (async () => {
          let refreshed = false;
          try {
            if (data.tokens?.refresh_token) {
              refreshed = !!(
                await runOAuth({
                  url: view.url,
                  config,
                  data,
                  local: this.env.ENVIRONMENT === "local",
                })
              ).authorized;
            }
          } catch {
            // SDK 拒绝刷新后，要求用户重新授权。
          }
          if (await store.refreshOAuth(id, version, refreshKey, refreshed ? data : null))
            this.changed("mcp");
        })().finally(() => this.oauthRefreshes.delete(refreshKey));
        this.oauthRefreshes.set(refreshKey, refresh);
      }
      await refresh;
      current = await store.oauthData(id);
    }
    if (!(await allowed()) || current?.view.version !== version)
      return { error: "MCP 连接已更新，请重新发起请求" };
    const token = current.data?.tokens?.access_token;
    return current.view.oauth?.status === "authorized" && token
      ? { token }
      : { error: REAUTHORIZE };
  }

  async testMcp(id: string): Promise<McpView | null> {
    const target = await this.mcpConfigs().target(id);
    if (!target) return null;
    try {
      const session = await openMcp(target, {
        local: this.env.ENVIRONMENT === "local",
        oauthToken: (rejected, final) =>
          this.mcpAccessToken(id, target.view.version, rejected, undefined, final),
      });
      try {
        return await this.recordMcpCheck(id, target.view.version, session.catalog, null);
      } finally {
        await session.close();
      }
    } catch (error) {
      return this.recordMcpCheck(id, target.view.version, [], mcpError(error));
    }
  }
  /** 这个 agent 被授权的 MCP（编辑页、agent 详情用）。 */
  async agentMcpIds(agentId: string): Promise<string[]> {
    return this.mcpConfigs().mcpIdsFor(agentId);
  }
  /** AgentDO 开一轮时：这个 agent 有权限、并且整体启用的连接，带解密后的凭证（只在两个 DO 之间传）。 */
  async mcpTargets(agentId: string): Promise<McpTarget[]> {
    if (!this.accounts().getAgent(agentId)) return [];
    const targets = await Promise.all(
      this.mcpConfigs()
        .usableFor(agentId)
        .map((c) => this.mcpConfigs().target(c.id)),
    );
    return targets.filter((t): t is McpTarget => !!t?.view.enabled);
  }
  /** 调工具前复查：agent 还在、还有权限、连接还启用、配置没变过。 */
  async mcpAllowed(agentId: string, id: string, version: number): Promise<boolean> {
    if (!this.accounts().getAgent(agentId)) return false;
    const current = this.mcpConfigs().get(id);
    return !!current?.enabled && current.version === version && current.agentIds.includes(agentId);
  }
  async recordMcpCheck(
    id: string,
    version: number,
    tools: McpToolView[],
    error: string | null,
  ): Promise<McpView | null> {
    const current = this.mcpConfigs().recordCheck(id, version, { tools, error });
    if (current) this.changed("mcp");
    return current;
  }
  /** 保存 agent 时校验 mcpIds：每个都得是这个用户自己的连接。不认识的报错，不悄悄忽略。 */
  private checkMcpIds(ids: string[] | undefined): InputError | null {
    const unknown = this.mcpConfigs().unknownIds(ids ?? []);
    return unknown.length ? { inputError: "选的 MCP 连接不存在，请刷新后重试" } : null;
  }

  private accounting(): UsageStore {
    this.usageStore ??= new UsageStore(this.sql.bind(this), (body) =>
      this.ctx.storage.transactionSync(body),
    );
    return this.usageStore;
  }

  async usageReport(query: UsageQuery): Promise<UsageResponse> {
    return this.accounting().query(query);
  }
  async modelPrices(providerId: string): Promise<ModelPrice[] | null> {
    const provider = this.providers().get(providerId);
    return provider ? this.accounting().settings.prices(providerId, provider.kind) : null;
  }
  async saveModelPrice(providerId: string, price: SaveModelPrice): Promise<ModelPrice | null> {
    if (!this.providers().get(providerId)) return null;
    const saved = this.accounting().settings.savePrice(providerId, price, Date.now());
    this.changed("usage");
    return saved;
  }
  async resetModelPrice(providerId: string, model: string): Promise<boolean> {
    if (!this.providers().get(providerId)) return false;
    this.accounting().settings.resetPrice(providerId, model);
    this.changed("usage");
    return true;
  }
  async agentBudget(agentId: string): Promise<BudgetResponse | null> {
    if (!this.accounts().getAgent(agentId)) return null;
    const store = this.accounting();
    return { budget: store.settings.budget(agentId), month: store.spent(agentId) };
  }
  async saveAgentBudget(agentId: string, budget: AgentBudget): Promise<BudgetResponse | null> {
    if (!this.accounts().getAgent(agentId)) return null;
    this.accounting().settings.saveBudget(agentId, budget);
    this.changed("usage");
    return this.agentBudget(agentId);
  }

  async usagePermit(
    agentId: string,
    providerId: string,
    model: string,
    taskId: string | null,
    purpose: "reply" | "summary" = "reply",
  ): Promise<UsagePermit> {
    const agent = this.accounts().getAgent(agentId),
      provider = this.providers().get(providerId);
    if (!agent || !provider)
      return { allowed: false, error: { code: "no_model", detail: "agent 或 Provider 已不存在" } };
    if (taskId) {
      const task = this.delegations().get(taskId);
      if (
        !task ||
        task.toAgentId !== agentId ||
        (task.status !== "running" &&
          task.status !== "pending" &&
          !(purpose === "summary" && task.status === "needs_input"))
      )
        return {
          allowed: false,
          error: { code: "internal", detail: "任务已停止或不属于这个 agent" },
        };
    }
    const price =
      this.accounting()
        .settings.prices(providerId, provider.kind)
        .find((p) => p.model === model) ?? null;
    const error = await this.checkUsageBudget(agentId, taskId, price, false);
    return error
      ? { allowed: false, error }
      : { allowed: true, agentName: agent.name, providerName: provider.name, price };
  }

  async reportUsage(record: UsageRecord): Promise<void> {
    if (this.accounting().record(record)) this.changed("usage");
  }

  async checkUsageBudget(
    agentId: string,
    taskId: string | null,
    price: ModelPrice | null,
    afterCall: boolean,
  ): Promise<ChatError | null> {
    const store = this.accounting();
    const reason = budgetReason(
      store.settings.budget(agentId),
      store.spent(agentId),
      taskId ? store.spent(agentId, taskId) : null,
      price,
      afterCall,
    );
    return reason ? { code: "budget_exceeded", detail: reason } : null;
  }

  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private providers(): ProviderStore {
    this.store ??= new ProviderStore(this.sql.bind(this), () =>
      importMasterKey(this.env.MASTER_KEY),
    );
    return this.store;
  }

  private accounts(): AccountStore {
    this.account ??= new AccountStore(this.sql.bind(this));
    return this.account;
  }

  /** 委派任务的表。不叫 tasks()：SDK 的 Agent 基类已经有同名成员了。 */
  private delegations(): TaskStore {
    this.taskStore ??= new TaskStore(this.sql.bind(this));
    return this.taskStore;
  }

  /** 引导做到哪了，从数据算出来。 */
  async getOnboarding(): Promise<OnboardingState> {
    return this.accounts().onboarding(this.providers().list().length > 0);
  }

  async getProfile(): Promise<UserProfile> {
    return this.accounts().profile();
  }

  async setProfile(profile: UserProfile): Promise<UserProfile> {
    const saved = this.accounts().setProfile(profile);
    this.changed("profile");
    return saved;
  }

  async listAgents(): Promise<AgentView[]> {
    return this.accounts().listAgents();
  }

  async getAgent(id: string): Promise<AgentView | null> {
    return this.accounts().getAgent(id);
  }

  /**
   * 在目录里登记一个 agent（第一个自动成为主 agent）。
   * 人格和模型由 Worker 接着写进这个 agent 自己的 AgentDO。
   */
  async createAgent(input: CreateAgentRequest): Promise<AgentView | InputError> {
    if (!this.providers().get(input.model.providerId)) {
      return { inputError: "选的 Provider 不存在" };
    }
    const bad =
      this.checkMcpIds(input.mcpIds) ??
      this.checkSkillIds(input.skillIds) ??
      (input.localMcpIds?.some((id) => !this.localMcp().has(id))
        ? { inputError: "选的本机 MCP 不存在" }
        : null);
    if (bad) return bad;
    const agent = this.accounts().createAgent({ name: input.name, color: input.color });
    if (input.skillIds?.length) this.skills().setGrants(agent.id, input.skillIds);
    if (input.localMcpIds?.length) this.localMcp().setGrants(agent.id, input.localMcpIds);
    if (input.mcpIds?.length) {
      this.mcpConfigs().setGrants(agent.id, input.mcpIds);
      this.changed("mcp");
    }
    this.changed("agents");
    return agent;
  }

  /** 改名字、颜色（人格、模型在 AgentDO 里，由 Worker 接着写）。 */
  async updateAgent(id: string, input: UpdateAgentRequest): Promise<AgentView | InputError | null> {
    if (!this.providers().get(input.model.providerId)) {
      return { inputError: "选的 Provider 不存在" };
    }
    const bad =
      this.checkMcpIds(input.mcpIds) ??
      this.checkSkillIds(input.skillIds) ??
      (input.localMcpIds?.some((id) => !this.localMcp().has(id))
        ? { inputError: "选的本机 MCP 不存在" }
        : null);
    if (bad) return bad;
    const agent = this.accounts().updateAgent(id, { name: input.name, color: input.color });
    if (agent) {
      this.mcpConfigs().setGrants(id, input.mcpIds);
      if (input.skillIds) this.skills().setGrants(id, input.skillIds);
      if (input.localMcpIds) this.localMcp().setGrants(id, input.localMcpIds);
      this.changed("agents");
      // 连接卡片上「哪些 agent 能用」也变了
      this.changed("mcp");
    }
    return agent;
  }

  /** 置顶或取消置顶。可以置顶好几个；改完通知这个用户的所有设备重新拉 agent 列表。 */
  async setAgentPinned(id: string, pinned: boolean): Promise<AgentView | null> {
    const agent = this.accounts().setPinned(id, pinned);
    if (agent) this.changed("agents");
    return agent;
  }

  /** 从目录里删掉一个工作 agent。它自己的数据由 Worker 接着让 AgentDO 清掉。还有没做完的任务就不让删。 */
  async deleteAgent(id: string): Promise<"deleted" | "not_found" | "primary" | "busy"> {
    if (this.accounts().getAgent(id) && this.delegations().active(id).length > 0) return "busy";
    const result = this.accounts().deleteAgent(id);
    if (result === "deleted") {
      this.mcpConfigs().removeAgent(id);
      this.changed("agents");
      this.changed("mcp");
    }
    return result;
  }

  async listAgentMemories(id: string, before?: number) {
    if (!this.accounts().getAgent(id)) return null;
    return (await this.agentStub(id)).listMemories(before);
  }

  async deleteAgentMemories(id: string, memoryId?: string): Promise<number | null> {
    if (!this.accounts().getAgent(id)) return null;
    return (await this.agentStub(id)).deleteMemories(memoryId);
  }

  /** 这个 agent 现在是什么角色。AgentDO 每轮生成前问一次，按角色挂工具。 */
  async roleOf(agentId: string): Promise<AgentRole> {
    return this.accounts().primaryAgentId() === agentId ? "primary" : "worker";
  }

  /** 工作 agent 列表（不含主 agent），带是否正在忙（在回复或者有没做完的任务）。 */
  async listWorkers(): Promise<AgentSummary[]> {
    const busy = new Map(
      this.accounts()
        .activities()
        .map((a) => [a.agentId, a.busy]),
    );
    const tasked = new Set(
      this.delegations()
        .active()
        .map((t) => t.toAgentId),
    );
    return this.accounts()
      .listAgents()
      .filter((a) => !a.isPrimary)
      .map((a) => ({
        id: a.id,
        name: a.name,
        busy: (busy.get(a.id) ?? false) || tasked.has(a.id),
      }));
  }

  // ---------------------------------------------------------------------------
  // 委派任务。调用方 id 都是 AgentDO 根据自己的名字传的，校验在 TaskStore 里。
  // ---------------------------------------------------------------------------

  /** 主 agent 调 delegate：建任务，通知工作 agent 开工。 */
  async delegate(input: {
    fromAgentId: string;
    toAgentId: string;
    brief: string;
    expectedOutput: string;
  }): Promise<TaskResult> {
    const created = this.delegations().create({
      ...input,
      primaryAgentId: this.accounts().primaryAgentId(),
      agentIds: this.accounts()
        .listAgents()
        .map((a) => a.id),
    });
    if (!created.ok) return created;
    this.taskChanged(created.task);
    const from = this.accounts().getAgent(input.fromAgentId);
    try {
      await (await this.agentStub(input.toAgentId)).startTask({
        taskId: created.task.id,
        brief: created.task.brief,
        expectedOutput: created.task.expectedOutput,
        fromName: from?.name ?? "主 agent",
      });
    } catch (e) {
      console.error("通知工作 agent 开工失败", e);
      return this.finish(this.delegations().fail(created.task.id, "工作 agent 没能开工"), "failed");
    }
    const started = this.delegations().start(created.task.id);
    if (started.ok) {
      this.taskChanged(started.task);
      await this.scheduleTimeoutCheck();
    }
    return started;
  }

  /** 客户端只读查询。UserDO 已按登录用户隔离，再检查执行者和目录。 */
  async taskForAgent(taskId: string, agentId: string): Promise<TaskView | null> {
    const task = this.delegations().get(taskId);
    return task?.toAgentId === agentId && this.accounts().getAgent(agentId) ? task : null;
  }

  /** 主 agent 查任务。只能查自己发起的。 */
  async getTask(taskId: string, callerId: string): Promise<TaskResult> {
    const task = this.delegations().get(taskId);
    if (!task || task.fromAgentId !== callerId) return { ok: false, error: "没有这个任务" };
    return { ok: true, task };
  }

  /** 主 agent 回答提问 / 补充说明：任务回到 running，消息转给工作 agent。 */
  async replyTask(taskId: string, callerId: string, message: string): Promise<TaskResult> {
    const result = this.delegations().reply(taskId, callerId);
    if (!result.ok) return result;
    this.taskChanged(result.task);
    await this.scheduleTimeoutCheck();
    try {
      await (await this.agentStub(result.task.toAgentId)).continueTask(taskId, message);
    } catch (e) {
      console.error("把回复转给工作 agent 失败", e);
      return this.finish(this.delegations().fail(taskId, "回复没能转给工作 agent"), "failed");
    }
    return result;
  }

  /** 主 agent 取消任务：让工作 agent 停下。主 agent 自己发起的，不用再通知它。 */
  async cancelTask(taskId: string, callerId: string): Promise<TaskResult> {
    const result = this.delegations().cancel(taskId, callerId);
    if (!result.ok) return result;
    this.taskChanged(result.task);
    await (await this.agentStub(result.task.toAgentId))
      .abortTask(taskId)
      .catch((e: unknown) => console.error("让工作 agent 停下失败", e));
    return result;
  }

  /** 工作 agent 报进展（定期调，用来判断有没有卡住）。 */
  async touchTask(taskId: string, callerId: string): Promise<void> {
    this.delegations().touch(taskId, callerId);
  }

  /** 工作 agent 反问：任务转成 needs_input，唤醒主 agent。 */
  async askRequester(taskId: string, callerId: string, question: string): Promise<TaskResult> {
    return this.finish(this.delegations().ask(taskId, callerId, question), "needs_input");
  }

  /** 工作 agent 交结果：任务完成，唤醒主 agent。 */
  async completeTask(taskId: string, callerId: string, result: string): Promise<TaskResult> {
    return this.finish(this.delegations().complete(taskId, callerId, result), "done");
  }

  /** 工作 agent 那边出错了（模型报错、被打断）。 */
  async failTask(taskId: string, callerId: string, error: string): Promise<TaskResult> {
    return this.finish(this.delegations().fail(taskId, error, callerId), "failed");
  }

  /** 定时检查：running 而且一直没进展的任务转失败，让工作 agent 停下，唤醒主 agent。 */
  async checkTaskTimeouts(): Promise<void> {
    for (const t of this.delegations().timedOut()) {
      await (await this.agentStub(t.toAgentId))
        .abortTask(t.id)
        .catch((e: unknown) => console.error("让超时的工作 agent 停下失败", e));
      await this.finish(this.delegations().fail(t.id, "超时：10 分钟一直没有进展"), "failed");
    }
    // 没有在跑的任务了，就不用再定时检查。
    if (
      !this.delegations()
        .active()
        .some((t) => t.status === "running")
    ) {
      for (const s of await this.listSchedules({ type: "interval" })) {
        if (s.callback === "checkTaskTimeouts") await this.cancelSchedule(s.id);
      }
    }
  }

  /** 状态改成功了：推给客户端，再唤醒主 agent（插一条任务通知）。 */
  private async finish(result: TaskResult, event: TaskEventKind): Promise<TaskResult> {
    if (!result.ok) return result;
    const task = result.task;
    this.taskChanged(task);
    const agent = this.accounts().getAgent(task.toAgentId);
    const text =
      event === "done"
        ? (task.result ?? "")
        : event === "needs_input"
          ? (task.question ?? "")
          : (task.error ?? "");
    try {
      await (await this.agentStub(task.fromAgentId)).onTaskEvent({
        type: "task",
        taskId: task.id,
        agentId: task.toAgentId,
        agentName: agent?.name ?? "工作 agent",
        event,
        brief: task.brief,
        text,
      });
    } catch (e) {
      console.error("唤醒主 agent 失败", e);
    }
    return result;
  }

  private taskChanged(task: TaskView): void {
    this.broadcastUser({ type: "user.task", task });
  }

  // 两个 DO 互相调用，返回类型写明，不然 TypeScript 推断会绕成一圈推不出来。
  private agentStub(agentId: string): Promise<DurableObjectStub<AgentDO>> {
    return getAgentByName<Env, AgentDO>(this.env.AGENT_DO, agentObjectName(this.name, agentId));
  }

  /**
   * 有任务在跑时，每分钟检查一次有没有卡住的。
   * scheduleEvery 是幂等的：同样的参数调多少次都只有一个定时器。没有在跑的任务时检查里会把它取消。
   */
  private async scheduleTimeoutCheck(): Promise<void> {
    await this.scheduleEvery(TIMEOUT_CHECK_SECONDS, "checkTaskTimeouts");
  }

  /** AgentDO 通知：某个 agent 开始 / 结束回复了。记下来，推给这个用户所有的连接。 */
  async reportActivity(activity: AgentActivity): Promise<void> {
    this.accounts().setActivity(activity);
    this.broadcastUser({ type: "user.activity", activity });
  }

  /**
   * 给 AgentDO 调模型用：解密出 Key。只在服务端两个 DO 之间传，不会返回给客户端。
   * Provider 已经删了就返回 null。
   */
  async resolveModel(
    providerId: string,
    model: string,
  ): Promise<(ProviderTarget & { contextWindow: number | null }) | null> {
    const store = this.providers();
    const target = await store.target(providerId);
    if (!target) return null;
    const details = store.get(providerId)?.modelDetails?.find((entry) => entry.id === model);
    return { ...target, contextWindow: details?.contextWindow ?? null };
  }

  async listProviders(): Promise<ProviderView[]> {
    const refs = await Promise.all(
      this.accounts()
        .listAgents()
        .map(async (a) => (await (await this.agentStub(a.id)).getConfig()).model),
    );
    return this.providers()
      .list()
      .map((p) => ({ ...p, agentCount: refs.filter((m) => m?.providerId === p.id).length }));
  }

  async verifyProviderModel(id: string, model: string): Promise<ModelVerification | null> {
    const store = this.providers();
    const provider = store.get(id);
    if (!provider?.models.includes(model)) return null;
    const target = await store.target(id);
    if (!target) return null;
    let result: ModelVerification;
    try {
      const response = await generateText({
        model: createLanguageModel(target, model),
        prompt: "Reply with OK.",
        maxOutputTokens: 16,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(20_000),
        reasoning: "none",
      });
      result = {
        model,
        checkedAt: Date.now(),
        text: response.text.trim() ? "passed" : "failed",
        ...(response.text.trim() ? {} : { error: "模型没有返回文本，请检查模型和接口兼容性。" }),
      };
    } catch {
      result = {
        model,
        checkedAt: Date.now(),
        text: "failed",
        error: "文本调用失败，请检查连接、模型权限或余额。",
      };
    }
    store.recordVerification(id, result);
    this.changed("providers");
    return result;
  }

  /** 新加一个，加完马上测一次连接，把模型列表和状态一起存下。 */
  async createProvider(input: CreateProviderRequest): Promise<ProviderView | InputError> {
    return this.catchInput(async () => {
      const store = this.providers();
      const created = await store.create(input);
      const checked = (await this.check(created.id)) ?? created;
      this.changed("providers");
      return checked;
    });
  }

  /** 改完如果动了 Key 或地址，重新测一次。 */
  async updateProvider(
    id: string,
    input: UpdateProviderRequest,
  ): Promise<ProviderView | InputError | null> {
    return this.catchInput(async () => {
      const updated = await this.providers().update(id, input);
      if (!updated) return null;
      const result =
        input.apiKey !== undefined || input.baseUrl !== undefined
          ? ((await this.check(id)) ?? updated)
          : updated;
      this.changed("providers");
      return result;
    });
  }

  async saveProviderModel(
    id: string,
    input: SaveProviderModel,
  ): Promise<ProviderView | InputError | null> {
    return this.catchInput(async () => {
      const result = this.providers().saveModel(id, input);
      if (result) this.changed("providers");
      return result;
    });
  }

  async deleteProvider(id: string): Promise<boolean> {
    const deleted = this.providers().delete(id);
    if (deleted) this.changed("providers");
    return deleted;
  }

  /** 测一个已保存的 Provider，结果存下来，也原样返回给页面显示。 */
  async testProvider(
    id: string,
  ): Promise<{ provider: ProviderView; result: TestProviderResponse } | null> {
    const store = this.providers();
    const target = await store.target(id);
    if (!target) return null;
    const result = await checkProvider(target);
    const provider = store.recordCheck(id, result);
    if (provider) this.changed("providers");
    return provider ? { provider, result } : null;
  }

  private async check(id: string): Promise<ProviderView | null> {
    return (await this.testProvider(id))?.provider ?? null;
  }

  // ---------------------------------------------------------------------------
  // 全局事件的连接
  // ---------------------------------------------------------------------------

  override onConnect(connection: Connection<SessionState>, context: ConnectionContext): void {
    const request = context.request;
    const origin = request.headers.get("Origin");
    const desktop =
      new URL(request.url).searchParams.has("ticket") &&
      (origin === DESKTOP_ORIGIN ||
        (this.env.ENVIRONMENT === "local" && origin === "http://localhost:5173"));
    connection.setState({ ...INITIAL_SESSION, desktop });
  }

  /** 握手、心跳跟 AgentDO 一样；握手后只认 user.sync，回当前所有 agent 的状态。 */
  override onMessage(connection: Connection<SessionState>, message: WSMessage): void {
    if (typeof message === "string" && message.length > 2_000_000) {
      connection.close(1009, "message too large");
      return;
    }
    const result = handleClientFrame(
      connection.state ?? INITIAL_SESSION,
      typeof message === "string" ? message : null,
      readProtocolPolicy(this.env.MIN_PROTOCOL_VERSION),
      Date.now(),
    );
    if (
      connection.state?.phase === "ready" &&
      connection.state.deviceId &&
      (result.state.phase !== "ready" || !result.state.deviceId)
    ) {
      connection.close(1002, "device handshake repeated");
      return;
    }
    connection.setState(result.state);
    for (const reply of result.replies) connection.send(encodeMessage(reply));
    if (result.close) {
      connection.close(result.close.code, result.close.reason);
      return;
    }
    const event = result.forward;
    const state = result.state;
    if (state.phase === "ready" && state.desktop && state.app === "macos" && state.protocol >= 6) {
      if (event?.type === "device.hello") {
        if (state.deviceId) return;
        for (const old of this.getConnections<SessionState>()) {
          if (
            old.id !== connection.id &&
            old.state?.phase === "ready" &&
            old.state.deviceId === event.deviceId
          ) {
            this.localBridge.disconnect(old.id);
            old.setState({ ...old.state, deviceId: undefined, deviceSynced: false });
          }
        }
        this.localMcp().register(event, state.protocol);
        connection.setState({ ...state, deviceId: event.deviceId, deviceSynced: false });
      } else if (state.deviceId && event?.type === "device.tools") {
        const deviceId = state.deviceId;
        const store = this.localMcp();
        try {
          this.ctx.storage.transactionSync(() => store.publish(deviceId, event.servers));
          connection.setState({ ...state, deviceSynced: true });
          this.changed("mcp");
          this.changed("agents");
        } catch {
          connection.send(
            encodeMessage({ type: "error", code: "bad_message", message: "本机 MCP 清单无效" }),
          );
        }
      } else if (state.deviceSynced && event?.type === "local.confirm") {
        this.localBridge.confirm(connection.id, event.callId, event.accepted);
      } else if (state.deviceSynced && event?.type === "local.result") {
        this.localBridge.result(connection.id, event);
      }
    }
    if (result.forward?.type === "user.sync") {
      connection.send(
        encodeMessage({
          type: "user.snapshot",
          agents: this.accounts().activities(),
          tasks: this.delegations().snapshot(),
        }),
      );
    }
  }

  override onClose(connection: Connection<SessionState>): void {
    this.localBridge.disconnect(connection.id);
    if (connection.state?.phase === "ready" && connection.state.deviceId) {
      this.changed("mcp");
    }
  }

  /** 某类数据变了，告诉这个用户所有的连接（别的标签页、别的设备）去重新拉。 */
  private changed(topic: ChangeTopic): void {
    this.broadcastUser({ type: "user.changed", topic });
  }

  private broadcastUser(message: ServerMessage): void {
    const text = encodeMessage(message);
    for (const conn of this.getConnections<SessionState>()) {
      if (conn.state?.phase === "ready") conn.send(text);
    }
  }

  private async catchInput<T>(run: () => Promise<T>): Promise<T | InputError> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof ProviderInputError || e instanceof McpInputError)
        return { inputError: e.message };
      throw e;
    }
  }
}
