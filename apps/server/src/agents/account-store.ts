/**
 * 用户级的设置：「关于你」、agent 目录、主 agent 指针。跑在 UserDO 里。
 *
 * 跟 ProviderStore 一样，SQL 执行函数从外面传进来，测试里用 node:sqlite。
 * agent 的详情（人格、模型、对话）不在这里，在它自己的 AgentDO 里。
 */
import {
  type AgentActivity,
  type AgentColor,
  type AgentView,
  EMPTY_PROFILE,
  type OnboardingState,
  UserProfile,
} from "@sololab/protocol";
import type { Sql } from "../providers/store.ts";

interface AgentRow {
  id: string;
  name: string;
  color: AgentColor;
  pinned_at: number | null;
  created_at: number;
}

export class AccountStore {
  private migrated = false;
  private readonly sql: Sql;
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(
    sql: Sql,
    now: () => number = Date.now,
    newId: () => string = () => crypto.randomUUID(),
  ) {
    this.sql = sql;
    this.now = now;
    this.newId = newId;
  }

  private migrate(): void {
    if (this.migrated) return;
    // 只有一行。谁是主 agent 只看这里的指针，agent 自己不存标记。
    this.sql`CREATE TABLE IF NOT EXISTS user_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      primary_agent_id TEXT,
      default_profile TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    )`;
    this.sql`INSERT OR IGNORE INTO user_settings (id, updated_at) VALUES (1, ${this.now()})`;
    // 每个 agent 是不是正在回复、最后一条消息的预览。侧栏用，由 AgentDO 通知过来。
    this.sql`CREATE TABLE IF NOT EXISTS agent_activity (
      agent_id TEXT PRIMARY KEY,
      busy INTEGER NOT NULL DEFAULT 0,
      preview_json TEXT,
      updated_at INTEGER NOT NULL
    )`;
    this.sql`CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`;
    // 后加的列：置顶时间。老用户的表里没有，先看一眼再补。
    const columns = this.sql<{ name: string }>`PRAGMA table_info(agents)`.map((c) => c.name);
    if (!columns.includes("pinned_at")) this.sql`ALTER TABLE agents ADD COLUMN pinned_at INTEGER`;
    this.migrated = true;
  }

  private settings(): { primary_agent_id: string | null; default_profile: string } {
    this.migrate();
    return this.sql<{ primary_agent_id: string | null; default_profile: string }>`
      SELECT primary_agent_id, default_profile FROM user_settings WHERE id = 1`[0] as {
      primary_agent_id: string | null;
      default_profile: string;
    };
  }

  /** 存的 JSON 读不出来（比如以后加了字段的旧数据），就补成空的，不让整个页面崩。 */
  profile(): UserProfile {
    const parsed = UserProfile.safeParse({
      ...EMPTY_PROFILE,
      ...JSON.parse(this.settings().default_profile),
    });
    return parsed.success ? parsed.data : EMPTY_PROFILE;
  }

  setProfile(profile: UserProfile): UserProfile {
    this.migrate();
    this.sql`UPDATE user_settings SET default_profile = ${JSON.stringify(profile)},
      updated_at = ${this.now()} WHERE id = 1`;
    return this.profile();
  }

  primaryAgentId(): string | null {
    return this.settings().primary_agent_id;
  }

  listAgents(): AgentView[] {
    const primary = this.primaryAgentId();
    return this.sql<AgentRow>`SELECT * FROM agents ORDER BY created_at, id`.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      isPrimary: r.id === primary,
      pinnedAt: r.pinned_at ?? null,
      createdAt: r.created_at,
    }));
  }

  getAgent(id: string): AgentView | null {
    return this.listAgents().find((a) => a.id === id) ?? null;
  }

  /** 在目录里登记一个 agent。还没有主 agent 的话，它就是主 agent。 */
  createAgent(input: { name: string; color: AgentColor }): AgentView {
    this.migrate();
    const id = this.newId();
    const now = this.now();
    this.sql`INSERT INTO agents (id, name, color, created_at)
      VALUES (${id}, ${input.name.trim()}, ${input.color}, ${now})`;
    if (!this.primaryAgentId()) {
      this.sql`UPDATE user_settings SET primary_agent_id = ${id}, updated_at = ${now} WHERE id = 1`;
    }
    return this.getAgent(id) as AgentView;
  }

  /** 改名字、颜色。没有这个 agent 返回 null。 */
  updateAgent(id: string, input: { name: string; color: AgentColor }): AgentView | null {
    this.migrate();
    this
      .sql`UPDATE agents SET name = ${input.name.trim()}, color = ${input.color} WHERE id = ${id}`;
    return this.getAgent(id);
  }

  /**
   * 置顶或取消置顶。已经置顶的再置顶一次，保留原来的时间（先后顺序不变）。
   * 没有这个 agent 返回 null。
   */
  setPinned(id: string, pinned: boolean): AgentView | null {
    this.migrate();
    if (pinned) {
      this.sql`UPDATE agents SET pinned_at = COALESCE(pinned_at, ${this.now()}) WHERE id = ${id}`;
    } else {
      this.sql`UPDATE agents SET pinned_at = NULL WHERE id = ${id}`;
    }
    return this.getAgent(id);
  }

  /**
   * 从目录里删掉一个 agent（连同它的状态）。主 agent 不能删。
   * 返回 "deleted" / "not_found" / "primary"。
   */
  deleteAgent(id: string): "deleted" | "not_found" | "primary" {
    this.migrate();
    if (!this.getAgent(id)) return "not_found";
    if (this.primaryAgentId() === id) return "primary";
    this.sql`DELETE FROM agents WHERE id = ${id}`;
    this.sql`DELETE FROM agent_activity WHERE agent_id = ${id}`;
    return "deleted";
  }

  /** 记下某个 agent 的最新状态。 */
  setActivity(activity: AgentActivity): void {
    this.migrate();
    const preview = activity.preview ? JSON.stringify(activity.preview) : null;
    this.sql`INSERT INTO agent_activity (agent_id, busy, preview_json, updated_at)
      VALUES (${activity.agentId}, ${activity.busy ? 1 : 0}, ${preview}, ${this.now()})
      ON CONFLICT (agent_id) DO UPDATE SET busy = excluded.busy,
        preview_json = COALESCE(excluded.preview_json, agent_activity.preview_json),
        updated_at = excluded.updated_at`;
  }

  /** 每个 agent 的状态。还没聊过的 agent 是空闲、没有预览。 */
  activities(): AgentActivity[] {
    this.migrate();
    const rows = this.sql<{ agent_id: string; busy: number; preview_json: string | null }>`
      SELECT agent_id, busy, preview_json FROM agent_activity`;
    const byId = new Map(rows.map((r) => [r.agent_id, r]));
    return this.listAgents().map((a) => {
      const r = byId.get(a.id);
      return {
        agentId: a.id,
        busy: r?.busy === 1,
        preview: r?.preview_json ? JSON.parse(r.preview_json) : null,
      };
    });
  }

  /** 引导做到哪了。有主 agent 就算做完；「关于你」可以跳过，不算条件。 */
  onboarding(hasProvider: boolean): OnboardingState {
    const p = this.profile();
    return {
      hasProvider,
      hasProfile: !!(p.name || p.background || p.preferences),
      primaryAgentId: this.primaryAgentId(),
    };
  }
}
