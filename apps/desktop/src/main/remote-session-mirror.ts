/**
 * 主进程会话状态镜像（RemoteSessionMirror）。
 *
 * 为什么需要它：
 * 1. 电脑上发起的任务跑到一半时，用户掏出手机点进该会话，直接从内存秒出当前快照与最新序号 `seq`，
 *    不用再去调底层 ACP 子进程的 `session/load`（避免打断正在流式生成的任务或造成桌面端消息重复）；
 * 2. 保留最近 300 条增量事件环形缓冲，手机进电梯闪断几秒重连后只补差量，省流量且不闪屏。
 */
import type { AgentEvent } from "@sololab/agent-protocol";
import {
  applyRemoteSessionEvent,
  createRemoteSessionSnapshot,
  type RemoteSessionEvent,
  type RemoteSessionSnapshot,
} from "@sololab/remote-protocol";
import type { AgentPresetId } from "../shared/agent.ts";
import type { AgentCenter } from "./agent-center.ts";

const MAX_MIRRORED_SESSIONS = 24;
const MAX_RECENT_EVENTS_PER_SESSION = 300;

type SequencedEvent = {
  seq: number;
  event: RemoteSessionEvent;
};

type MirroredSession = {
  snapshot: RemoteSessionSnapshot;
  recentEvents: SequencedEvent[];
  lastAccessMs: number;
};

export type SessionMirrorNotification =
  | {
      kind: "event";
      sessionId: string;
      seq: number;
      event: RemoteSessionEvent;
    }
  | {
      kind: "reset";
      sessionId: string;
      snapshot: RemoteSessionSnapshot;
    };

export class RemoteSessionMirror {
  readonly #agentCenter: Pick<AgentCenter, "subscribe" | "loadSession" | "status">;
  readonly #sessions = new Map<string, MirroredSession>();
  readonly #loading = new Map<string, Promise<RemoteSessionSnapshot>>();
  readonly #listeners = new Set<(notification: SessionMirrorNotification) => void>();
  #unsubscribeCenter: (() => void) | undefined;

  constructor(agentCenter: Pick<AgentCenter, "subscribe" | "loadSession" | "status">) {
    this.#agentCenter = agentCenter;
    this.#unsubscribeCenter = this.#agentCenter.subscribe((event) => this.#onAgentEvent(event));
  }

  dispose(): void {
    this.#unsubscribeCenter?.();
    this.#unsubscribeCenter = undefined;
    this.#listeners.clear();
    this.#sessions.clear();
    this.#loading.clear();
  }

  subscribe(listener: (notification: SessionMirrorNotification) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  isSessionRunning(sessionId: string): boolean {
    return this.#sessions.get(sessionId)?.snapshot.isRunning ?? false;
  }

  getSnapshot(sessionId: string): RemoteSessionSnapshot | undefined {
    const entry = this.#sessions.get(sessionId);
    if (!entry) return undefined;
    entry.lastAccessMs = Date.now();
    return entry.snapshot;
  }

  /**
   * 供手机断线重连补齐差量：
   * - 若 `afterSeq` 仍在环形缓冲范围内，返回漏掉的事件列表；
   * - 若落后太多或会话刚重置，返回 `null`，调用方直接下发完整 `snapshot`。
   */
  getEventsAfter(sessionId: string, afterSeq: number): SequencedEvent[] | null {
    const entry = this.#sessions.get(sessionId);
    if (!entry?.snapshot.hydrated) return null;
    if (afterSeq === entry.snapshot.seq) return [];
    if (afterSeq > entry.snapshot.seq) return null;
    const firstBuffered = entry.recentEvents[0];
    if (!firstBuffered || afterSeq < firstBuffered.seq - 1) {
      return null;
    }
    return entry.recentEvents.filter((item) => item.seq > afterSeq);
  }

  /** 打开会话：内存已就绪则直接返回快照，否则安全触发一次底层历史重放。 */
  async openSession(params: {
    sessionId: string;
    cwd: string;
    presetId?: AgentPresetId;
  }): Promise<RemoteSessionSnapshot> {
    const existing = this.#sessions.get(params.sessionId);
    if (existing?.snapshot.hydrated) {
      existing.lastAccessMs = Date.now();
      return existing.snapshot;
    }

    const inFlight = this.#loading.get(params.sessionId);
    if (inFlight) return inFlight;

    const loadTask = this.#hydrateFromAgent(params).finally(() => {
      this.#loading.delete(params.sessionId);
    });
    this.#loading.set(params.sessionId, loadTask);
    return loadTask;
  }

  async #hydrateFromAgent(params: {
    sessionId: string;
    cwd: string;
    presetId?: AgentPresetId;
  }): Promise<RemoteSessionSnapshot> {
    const status = await this.#agentCenter.status();
    const targetPreset = params.presetId
      ? status.agents.find((item) => item.presetId === params.presetId)
      : status.agents.find((item) => item.presetId === status.activePreset.id);
    const canLoad = Boolean(targetPreset?.agentCapabilities?.loadSession ?? true);

    if (!canLoad) {
      const fresh = applyRemoteSessionEvent(
        createRemoteSessionSnapshot({
          sessionId: params.sessionId,
          presetId: params.presetId ?? status.activePreset.id,
          cwd: params.cwd,
          configOptions: targetPreset?.initialConfigOptions,
          modes: targetPreset?.initialModes ?? null,
        }),
        { kind: "replayFinished" },
      );
      this.#setEntry(params.sessionId, fresh);
      return fresh;
    }

    await this.#agentCenter.loadSession(
      {
        sessionId: params.sessionId,
        cwd: params.cwd,
        presetId: params.presetId,
      },
      "remote",
    );

    const hydrated = this.#sessions.get(params.sessionId)?.snapshot;
    if (hydrated) return hydrated;

    const fallback = applyRemoteSessionEvent(
      createRemoteSessionSnapshot({
        sessionId: params.sessionId,
        presetId: params.presetId,
        cwd: params.cwd,
      }),
      { kind: "replayFinished" },
    );
    this.#setEntry(params.sessionId, fallback);
    return fallback;
  }

  #onAgentEvent(event: AgentEvent): void {
    switch (event.kind) {
      case "sessionCreated": {
        let snap = createRemoteSessionSnapshot({
          sessionId: event.sessionId,
          presetId: event.presetId,
          cwd: event.cwd,
          configOptions: event.configOptions ?? undefined,
          modes: event.modes ?? null,
        });
        snap = applyRemoteSessionEvent(snap, { kind: "replayFinished" });
        this.#setEntry(event.sessionId, snap);
        this.#notify({ kind: "reset", sessionId: event.sessionId, snapshot: snap });
        return;
      }

      case "sessionLoadStarted": {
        const prev = this.#sessions.get(event.sessionId)?.snapshot;
        const resetSnap = createRemoteSessionSnapshot({
          sessionId: event.sessionId,
          presetId: event.presetId ?? prev?.presetId,
          cwd: event.cwd || prev?.cwd,
          title: prev?.title,
          updatedAt: prev?.updatedAt,
        });
        this.#setEntry(event.sessionId, resetSnap);
        return;
      }

      case "sessionLoadFinished": {
        const entry = this.#ensureEntry(event.sessionId, event.presetId, event.cwd, false);
        if (event.configOptions || event.modes !== undefined || event.cwd || event.presetId) {
          this.#apply(entry, {
            kind: "metadata",
            presetId: event.presetId,
            cwd: event.cwd,
            configOptions: event.configOptions ?? undefined,
            modes: event.modes ?? null,
          });
        }
        this.#apply(entry, { kind: "replayFinished" });
        this.#notify({ kind: "reset", sessionId: event.sessionId, snapshot: entry.snapshot });
        return;
      }

      case "promptStarted": {
        const entry = this.#ensureEntry(event.sessionId, event.presetId, undefined, true);
        this.#apply(entry, {
          kind: "promptStarted",
          turnId: event.turnId,
          text: event.text,
          imageCount: event.imageCount,
        });
        return;
      }

      case "promptFinished": {
        const entry = this.#ensureEntry(event.sessionId, event.presetId, undefined, true);
        this.#apply(entry, {
          kind: "promptFinished",
          turnId: event.turnId,
          ok: event.ok,
          stopReason: event.stopReason,
          error: event.error,
          cancelled: event.cancelled,
        });
        return;
      }

      case "sessionUpdate": {
        const sid = event.notification.sessionId;
        const entry = this.#ensureEntry(sid, event.presetId, undefined, true);
        this.#apply(entry, {
          kind: "update",
          update: event.notification.update,
          meta: event.notification._meta,
        });
        return;
      }

      default:
        return;
    }
  }

  #ensureEntry(
    sessionId: string,
    presetId: string | undefined,
    cwd: string | undefined,
    hydratedIfNew: boolean,
  ): MirroredSession {
    const existing = this.#sessions.get(sessionId);
    if (existing) {
      existing.lastAccessMs = Date.now();
      return existing;
    }
    let snapshot = createRemoteSessionSnapshot({
      sessionId,
      presetId,
      cwd,
    });
    if (hydratedIfNew) {
      snapshot = { ...snapshot, hydrated: true };
    }
    return this.#setEntry(sessionId, snapshot);
  }

  #setEntry(sessionId: string, snapshot: RemoteSessionSnapshot): MirroredSession {
    const entry: MirroredSession = {
      snapshot,
      recentEvents: [],
      lastAccessMs: Date.now(),
    };
    this.#sessions.set(sessionId, entry);
    this.#evictIfNeeded();
    return entry;
  }

  #apply(entry: MirroredSession, event: RemoteSessionEvent): void {
    const prevSnapshot = entry.snapshot;
    const nextSnapshot = applyRemoteSessionEvent(prevSnapshot, event);
    entry.snapshot = nextSnapshot;
    entry.lastAccessMs = Date.now();

    // 历史重放阶段等 sessionLoadFinished 统一推一次完整 snapshot，不在重放途中逐条刷屏。
    if (!prevSnapshot.hydrated && event.kind !== "promptStarted") {
      return;
    }

    const sequenced: SequencedEvent = { seq: nextSnapshot.seq, event };
    entry.recentEvents.push(sequenced);
    if (entry.recentEvents.length > MAX_RECENT_EVENTS_PER_SESSION) {
      entry.recentEvents.splice(0, entry.recentEvents.length - MAX_RECENT_EVENTS_PER_SESSION);
    }
    this.#notify({
      kind: "event",
      sessionId: nextSnapshot.sessionId,
      seq: nextSnapshot.seq,
      event,
    });
  }

  #evictIfNeeded(): void {
    if (this.#sessions.size <= MAX_MIRRORED_SESSIONS) return;
    const candidates = [...this.#sessions.entries()]
      .filter(([, entry]) => !entry.snapshot.isRunning)
      .sort((a, b) => a[1].lastAccessMs - b[1].lastAccessMs);

    while (this.#sessions.size > MAX_MIRRORED_SESSIONS && candidates.length > 0) {
      const oldest = candidates.shift();
      if (!oldest) break;
      this.#sessions.delete(oldest[0]);
    }
  }

  #notify(notification: SessionMirrorNotification): void {
    for (const listener of this.#listeners) {
      listener(notification);
    }
  }
}
