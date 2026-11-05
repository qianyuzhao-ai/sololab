/**
 * AgentDO：每个 agent 一个 Durable Object。
 *
 * 做的事：协议握手和心跳；存这个 agent 的人格描述和模型；对话（存消息、调模型、推流）。
 * 名字是「用户 id:agent id」，由 Worker 根据登录用户拼，见 names.ts。
 *
 * 对话没用 SDK 的 AIChatAgent，自己写（架构文档 v0.8）：
 * 调模型交给 AI SDK 的 streamText，消息存自己的表，用 packages/protocol 里的消息推给客户端。
 */
import {
  type AgentActivity,
  type ChatError,
  type ChatMessage,
  encodeMessage,
  type ModelRef,
  type ServerMessage,
} from "@sololab/protocol";
import {
  Agent,
  type AgentStaticOptions,
  type Connection,
  getAgentByName,
  type WSMessage,
} from "agents";
import { streamText } from "ai";
import {
  buildContext,
  buildSystemPrompt,
  CONTEXT_LIMIT,
  classifyError,
  toPreview,
  withLiveText,
} from "../chat/context.ts";
import { createLanguageModel } from "../chat/model.ts";
import { ChatStore } from "../chat/store.ts";
import {
  type ChatClientMessage,
  handleClientFrame,
  INITIAL_SESSION,
  readProtocolPolicy,
  type SessionState,
  type UserClientMessage,
} from "../protocol/session.ts";

/** 生成过程中多久落库一次已生成的文字。 */
const SAVE_EVERY_MS = 1000;

export class AgentDO extends Agent<Env> {
  // 连接时不要把实例名发给客户端。
  static override options: AgentStaticOptions = { sendIdentityOnConnect: false };

  /**
   * 不让 SDK 往客户端推它自己的消息（状态同步、MCP 列表等）。
   * 客户端只应该收到 packages/protocol 里定义的消息。
   */
  override shouldSendProtocolMessages(): boolean {
    return false;
  }

  private profileReady = false;
  private chatStore?: ChatStore;
  /** 正在生成的回复。同一时间只有一条。text 是到目前为止的完整文字（比库里的新）。 */
  private running: { messageId: string; text: string; controller: AbortController } | null = null;

  private chats(): ChatStore {
    this.chatStore ??= new ChatStore(this.sql.bind(this));
    return this.chatStore;
  }

  /** DO 启动时：上次被打断、一直停在「正在生成」的回复，标成出错。 */
  override async onStart(): Promise<void> {
    const closed = this.chats().closeDangling();
    const last = closed.at(-1);
    if (last) this.reportActivity(false, last);
  }

  /** 名字是「用户 id:agent id」，前半段就是用户 id。 */
  private userId(): string {
    return this.name.split(":")[0] ?? "";
  }

  /** 后半段是 agent id。 */
  private agentId(): string {
    return this.name.slice(this.name.indexOf(":") + 1);
  }

  /**
   * 告诉 UserDO 这个 agent 开始 / 结束回复了，UserDO 再推给这个用户所有的连接（侧栏用）。
   * 只是通知，失败了不影响对话，不等它。
   */
  private reportActivity(busy: boolean, last: ChatMessage | null): void {
    const activity: AgentActivity = {
      agentId: this.agentId(),
      busy,
      preview: last ? toPreview(last) : null,
    };
    getAgentByName(this.env.USER_DO, this.userId())
      .then((userDo) => userDo.reportActivity(activity))
      .catch((e) => console.error("通知 UserDO 失败", e));
  }

  /** 这个 agent 自己的配置，只有一行。用户画像覆盖（profile_override）等做 agent 编辑时再加。 */
  private ensureProfileTable(): void {
    if (this.profileReady) return;
    this.sql`CREATE TABLE IF NOT EXISTS profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      persona TEXT NOT NULL DEFAULT '',
      model_json TEXT,
      updated_at INTEGER NOT NULL
    )`;
    this.profileReady = true;
  }

  /** 写入人格描述和模型。创建 agent 时由 Worker 调用。 */
  async configure(input: { persona: string; model: ModelRef }): Promise<void> {
    this.ensureProfileTable();
    this.sql`INSERT INTO profile (id, persona, model_json, updated_at)
      VALUES (1, ${input.persona}, ${JSON.stringify(input.model)}, ${Date.now()})
      ON CONFLICT (id) DO UPDATE SET persona = excluded.persona,
        model_json = excluded.model_json, updated_at = excluded.updated_at`;
  }

  /** 读配置。还没配置过时 persona 是空、model 是 null。 */
  async getConfig(): Promise<{ persona: string; model: ModelRef | null }> {
    this.ensureProfileTable();
    const row = this.sql<{ persona: string; model_json: string | null }>`
      SELECT persona, model_json FROM profile WHERE id = 1`[0];
    return {
      persona: row?.persona ?? "",
      model: row?.model_json ? (JSON.parse(row.model_json) as ModelRef) : null,
    };
  }

  override onConnect(connection: Connection<SessionState>): void {
    connection.setState(INITIAL_SESSION);
  }

  override async onMessage(
    connection: Connection<SessionState>,
    message: WSMessage,
  ): Promise<void> {
    const policy = readProtocolPolicy(this.env.MIN_PROTOCOL_VERSION);
    const result = handleClientFrame(
      connection.state ?? INITIAL_SESSION,
      typeof message === "string" ? message : null,
      policy,
      Date.now(),
    );

    connection.setState(result.state);
    for (const reply of result.replies) {
      connection.send(encodeMessage(reply));
    }
    if (result.close) {
      connection.close(result.close.code, result.close.reason);
      return;
    }
    if (result.forward) this.handleChat(connection, result.forward);
  }

  // ---------------------------------------------------------------------------
  // 对话
  // ---------------------------------------------------------------------------

  private handleChat(
    connection: Connection<SessionState>,
    msg: ChatClientMessage | UserClientMessage,
  ): void {
    const store = this.chats();
    switch (msg.type) {
      case "chat.sync":
        // 正在生成的那条用内存里的实时文字，跟后面的 delta 接得上（见 withLiveText）。
        this.sendTo(connection, {
          type: "chat.history",
          messages: withLiveText(store.after(msg.afterSeq), this.running),
        });
        return;

      case "user.sync":
        // 用户级事件归 UserDO 管，连到 AgentDO 的客户端发这个就忽略。
        return;

      case "chat.stop":
        this.running?.controller.abort();
        return;

      case "chat.send": {
        if (this.running) {
          this.sendTo(connection, {
            type: "chat.rejected",
            clientId: msg.clientId,
            error: { code: "busy", detail: "上一条回复还没完成" },
          });
          return;
        }
        const userMessage = store.addUser(msg.text);
        this.broadcastChat({ type: "chat.message", message: userMessage });
        this.startGeneration();
        this.reportActivity(true, userMessage);
        return;
      }

      case "chat.retry": {
        if (this.running) {
          this.sendTo(connection, {
            type: "chat.rejected",
            clientId: null,
            error: { code: "busy", detail: "上一条回复还没完成" },
          });
          return;
        }
        // 最后一条是回复的话先删掉，再根据前面的消息重新生成。
        const last = store.last();
        if (!last) return;
        if (last.role === "assistant") {
          store.delete(last.id);
          this.broadcastChat({ type: "chat.removed", messageId: last.id });
        }
        this.startGeneration();
        this.reportActivity(true, store.last());
        return;
      }
    }
  }

  /**
   * 在后台开始生成，马上返回。
   *
   * 不能在 onMessage 里 await 整个生成：SDK 会等上一条消息处理完才处理同一连接的下一条，
   * 那样 chat.stop 要排到生成结束才轮到，停不下来。
   * 「正在生成」的锁在这里同步占上，免得前面几步 await 的空档里又进来一条消息、同时生成两条。
   * keepAliveWhile 保证生成期间 DO 不会因为空闲被回收。
   */
  private startGeneration(): void {
    const controller = new AbortController();
    this.running = { messageId: "", text: "", controller };
    this.keepAliveWhile(() => this.generate(controller))
      .catch((e) => console.error("生成回复时出错", e))
      .finally(() => {
        this.running = null;
      });
  }

  /** 根据现有的对话生成一条新回复，一边生成一边推给所有连接。 */
  private async generate(controller: AbortController): Promise<void> {
    const store = this.chats();
    const history = store.recent(CONTEXT_LIMIT);
    const config = await this.getConfig();
    const userDo = await getAgentByName(this.env.USER_DO, this.userId());
    const target = config.model ? await userDo.resolveModel(config.model.providerId) : null;

    const reply = store.startAssistant(config.model?.model ?? null);
    this.broadcastChat({ type: "chat.message", message: reply });

    if (!config.model || !target) {
      this.finishReply(reply.id, "", "error", {
        code: "no_model",
        detail: config.model ? "这个 agent 用的 Provider 已经删掉了" : "这个 agent 还没选模型",
      });
      return;
    }

    if (this.running) this.running.messageId = reply.id;
    let text = "";
    let error: ChatError | null = null;
    let usage: unknown;
    let lastSave = Date.now();

    try {
      const profile = await userDo.getProfile();
      const result = streamText({
        model: createLanguageModel(target, config.model.model),
        system: buildSystemPrompt(config.persona, profile) || undefined,
        messages: buildContext(history),
        abortSignal: controller.signal,
        maxRetries: 1,
      });
      for await (const part of result.fullStream) {
        if (part.type === "text-delta" && part.text) {
          text += part.text;
          if (this.running) this.running.text = text;
          this.broadcastChat({ type: "chat.delta", messageId: reply.id, text: part.text });
          if (Date.now() - lastSave > SAVE_EVERY_MS) {
            store.saveProgress(reply.id, text);
            lastSave = Date.now();
          }
        } else if (part.type === "error") {
          error = classifyError(part.error);
        } else if (part.type === "finish") {
          usage = part.totalUsage;
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) error = classifyError(e);
    }

    const status = controller.signal.aborted ? "stopped" : error ? "error" : "done";
    this.finishReply(reply.id, text, status, status === "error" ? error : null, usage);
  }

  private finishReply(
    id: string,
    text: string,
    status: "done" | "stopped" | "error",
    error: ChatError | null,
    usage?: unknown,
  ): void {
    const finished = this.chats().finish(id, { text, status, error, usage });
    this.broadcastChat({ type: "chat.done", messageId: id, status, error });
    // 空回复（出错、刚开始就停）不当预览，用前一条（用户的问题）。
    this.reportActivity(false, finished?.text ? finished : this.chats().lastWithText());
  }

  private sendTo(connection: Connection<SessionState>, message: ServerMessage): void {
    connection.send(encodeMessage(message));
  }

  /** 推给所有已经握手的连接（同一个账号开了几个标签页，都能看到）。 */
  private broadcastChat(message: ServerMessage): void {
    const text = encodeMessage(message);
    for (const conn of this.getConnections<SessionState>()) {
      if (conn.state?.phase === "ready") conn.send(text);
    }
  }
}
