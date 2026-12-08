/**
 * 本地会话快照与 Agent 配置模板缓存：
 * 1. 按 presetId + sessionId 轻量缓存最近打开的会话快照，重开 App 或切换会话时先秒开渲染，再在后台静默同步服务端；
 * 2. 按 presetId 记住最近一次看到的 configOptions / modes 结构，让「新聊天」草稿窗口也能直接选择模型、思考强度与权限模式。
 */
import type { AvailableCommand, SessionConfigOption, SessionModeState } from "@sololab/desktop/api";
import {
  type AgentSessionState,
  extractSessionSentImages,
  type SessionTurnImages,
} from "./session-reducer.ts";

const SNAPSHOT_STORAGE_KEY = "sololab.coding.sessionSnapshots.v1";
const SENT_IMAGES_STORAGE_KEY = "sololab.coding.sessionSentImages.v1";
const TEMPLATE_STORAGE_PREFIX = "sololab.coding.agentConfigTemplate.v1:";
const MAX_SNAPSHOTS = 6;
const MAX_IMAGE_SESSIONS = 200;
const MAX_SINGLE_SNAPSHOT_CHARS = 350_000;
const MAX_TOTAL_SNAPSHOT_CHARS = 1_200_000;

type SnapshotEnvelope = {
  savedAt: number;
  state: AgentSessionState;
};

type SnapshotStore = Record<string, SnapshotEnvelope>;

type SentImagesEnvelope = {
  savedAt: number;
  turns: SessionTurnImages[];
};

type SentImagesStore = Record<string, SentImagesEnvelope>;

export type AgentConfigTemplate = {
  configOptions: SessionConfigOption[];
  modes?: SessionModeState;
  /** 按模型 ID 缓存各自的思考强度范围（null 表示该模型不支持思考强度调节）。 */
  thoughtLevelByModel?: Record<string, Extract<SessionConfigOption, { type: "select" }> | null>;
  /** 缓存该 Agent 最近下发的斜杠命令与 Skill 列表，让新聊天草稿态也能用。 */
  availableCommands?: AvailableCommand[];
};

function snapshotKey(presetId: string, sessionId: string): string {
  return `${presetId}:${sessionId}`;
}

function readSnapshotStore(): SnapshotStore {
  try {
    const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as SnapshotStore;
  } catch {
    return {};
  }
}

function writeSnapshotStore(store: SnapshotStore): void {
  const entries = Object.entries(store).sort((a, b) => b[1].savedAt - a[1].savedAt);
  const kept: SnapshotStore = {};
  let totalChars = 2;
  for (const [key, envelope] of entries) {
    if (Object.keys(kept).length >= MAX_SNAPSHOTS) break;
    const serialized = JSON.stringify(envelope);
    if (serialized.length > MAX_SINGLE_SNAPSHOT_CHARS) continue;
    if (totalChars + serialized.length + key.length + 6 > MAX_TOTAL_SNAPSHOT_CHARS) continue;
    kept[key] = envelope;
    totalChars += serialized.length + key.length + 6;
  }
  try {
    if (Object.keys(kept).length === 0) {
      localStorage.removeItem(SNAPSHOT_STORAGE_KEY);
    } else {
      localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(kept));
    }
  } catch {
    // 存储空间不足时静默降级，不影响正常会话加载。
  }
}

/** 净化快照：本地预览态不保留 inProgress，也不标记为已与当前进程同步。 */
function sanitizeSessionSnapshot(state: AgentSessionState): AgentSessionState {
  const sanitizedSubagents = state.subagents
    ? Object.fromEntries(
        Object.entries(state.subagents).map(([id, entry]) => [
          id,
          entry.state === "running" || entry.state === "requires_action"
            ? { ...entry, state: "idle" as const, canCancel: false }
            : { ...entry, canCancel: false },
        ]),
      )
    : undefined;
  return {
    ...state,
    hydrated: false,
    ...(sanitizedSubagents ? { subagents: sanitizedSubagents } : {}),
    turns: state.turns.map((turn) => ({
      ...turn,
      localEchoPending: undefined,
      live: undefined,
      status: turn.status === "inProgress" ? "completed" : turn.status,
    })),
  };
}

export function readSessionSnapshot(
  presetId: string,
  sessionId: string,
): AgentSessionState | undefined {
  if (!presetId || !sessionId) return undefined;
  const store = readSnapshotStore();
  const entry = store[snapshotKey(presetId, sessionId)];
  if (!entry?.state || !Array.isArray(entry.state.turns)) return undefined;
  return entry.state;
}

export function writeSessionSnapshot(
  presetId: string,
  sessionId: string,
  state: AgentSessionState,
): void {
  if (!presetId || !sessionId) return;
  if (state.turns.length === 0 && !state.title) return;
  writeSessionSentImages(presetId, sessionId, state);
  const store = readSnapshotStore();
  store[snapshotKey(presetId, sessionId)] = {
    savedAt: Date.now(),
    state: sanitizeSessionSnapshot(state),
  };
  writeSnapshotStore(store);
}

export function removeSessionSnapshot(presetId: string, sessionId: string): void {
  if (!presetId || !sessionId) return;
  const store = readSnapshotStore();
  const key = snapshotKey(presetId, sessionId);
  if (!(key in store)) return;
  delete store[key];
  writeSnapshotStore(store);
}

function readSentImagesStore(): SentImagesStore {
  try {
    const raw = localStorage.getItem(SENT_IMAGES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as SentImagesStore;
  } catch {
    return {};
  }
}

function writeSentImagesStore(store: SentImagesStore): void {
  const entries = Object.entries(store)
    .sort((a, b) => b[1].savedAt - a[1].savedAt)
    .slice(0, MAX_IMAGE_SESSIONS);
  const kept: SentImagesStore = {};
  for (const [key, envelope] of entries) {
    kept[key] = envelope;
  }
  try {
    if (Object.keys(kept).length === 0) {
      localStorage.removeItem(SENT_IMAGES_STORAGE_KEY);
    } else {
      localStorage.setItem(SENT_IMAGES_STORAGE_KEY, JSON.stringify(kept));
    }
  } catch {
    // 存储空间不足时静默降级，不影响正常对话。
  }
}

function sanitizeTurnImages(raw: unknown): SessionTurnImages[] {
  if (!Array.isArray(raw)) return [];
  const result: SessionTurnImages[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.turnIndex !== "number" || !Number.isInteger(record.turnIndex)) continue;
    if (record.turnIndex < 0) continue;
    const signature = typeof record.signature === "string" ? record.signature : "";
    if (!Array.isArray(record.paths)) continue;
    const paths = record.paths.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
    if (paths.length === 0) continue;
    result.push({ turnIndex: record.turnIndex, signature, paths });
  }
  return result;
}

export function readSessionSentImages(presetId: string, sessionId: string): SessionTurnImages[] {
  if (!presetId || !sessionId) return [];
  const store = readSentImagesStore();
  return sanitizeTurnImages(store[snapshotKey(presetId, sessionId)]?.turns);
}

/** 持久化会话中用户发送过的本地图片路径，独立于全量快照大小限制，避免重启后丢失。 */
export function writeSessionSentImages(
  presetId: string,
  sessionId: string,
  state: AgentSessionState,
): void {
  if (!presetId || !sessionId) return;
  const extracted = extractSessionSentImages(state);
  if (extracted.length === 0) return;
  const store = readSentImagesStore();
  const key = snapshotKey(presetId, sessionId);
  const existing = sanitizeTurnImages(store[key]?.turns);
  const merged = new Map<string, SessionTurnImages>();
  for (const item of existing) {
    merged.set(`${item.turnIndex}:${item.signature}`, item);
  }
  for (const item of extracted) {
    merged.set(`${item.turnIndex}:${item.signature}`, item);
  }
  store[key] = {
    savedAt: Date.now(),
    turns: [...merged.values()].sort((a, b) => a.turnIndex - b.turnIndex),
  };
  writeSentImagesStore(store);
}

export function copySessionSentImages(
  presetId: string,
  fromSessionId: string,
  toSessionId: string,
): void {
  if (!presetId || !fromSessionId || !toSessionId) return;
  const existing = readSessionSentImages(presetId, fromSessionId);
  if (existing.length === 0) return;
  const store = readSentImagesStore();
  store[snapshotKey(presetId, toSessionId)] = {
    savedAt: Date.now(),
    turns: existing,
  };
  writeSentImagesStore(store);
}

export function removeSessionSentImages(presetId: string, sessionId: string): void {
  if (!presetId || !sessionId) return;
  const store = readSentImagesStore();
  const key = snapshotKey(presetId, sessionId);
  if (!(key in store)) return;
  delete store[key];
  writeSentImagesStore(store);
}

export function readAgentConfigTemplate(presetId: string): AgentConfigTemplate | undefined {
  if (!presetId) return undefined;
  try {
    const raw = localStorage.getItem(TEMPLATE_STORAGE_PREFIX + presetId);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<AgentConfigTemplate> | null;
    if (!parsed || typeof parsed !== "object") return undefined;
    const configOptions = Array.isArray(parsed.configOptions) ? parsed.configOptions : [];
    const modes =
      parsed.modes && typeof parsed.modes === "object" && Array.isArray(parsed.modes.availableModes)
        ? parsed.modes
        : undefined;
    const thoughtLevelByModel =
      parsed.thoughtLevelByModel &&
      typeof parsed.thoughtLevelByModel === "object" &&
      !Array.isArray(parsed.thoughtLevelByModel)
        ? parsed.thoughtLevelByModel
        : undefined;
    const availableCommands = Array.isArray(parsed.availableCommands)
      ? (parsed.availableCommands as AvailableCommand[])
      : undefined;
    if (configOptions.length === 0 && !modes && !availableCommands?.length) return undefined;
    return {
      configOptions,
      modes,
      ...(thoughtLevelByModel ? { thoughtLevelByModel } : {}),
      ...(availableCommands?.length ? { availableCommands } : {}),
    };
  } catch {
    return undefined;
  }
}

export function writeAgentConfigTemplate(presetId: string, template: AgentConfigTemplate): void {
  if (!presetId) return;
  if (
    template.configOptions.length === 0 &&
    !template.modes &&
    !template.availableCommands?.length
  ) {
    return;
  }
  try {
    const previous = readAgentConfigTemplate(presetId);
    const mergedThoughtLevels =
      previous?.thoughtLevelByModel || template.thoughtLevelByModel
        ? { ...previous?.thoughtLevelByModel, ...template.thoughtLevelByModel }
        : undefined;
    const availableCommands = template.availableCommands?.length
      ? template.availableCommands
      : previous?.availableCommands;
    const next: AgentConfigTemplate = {
      configOptions:
        template.configOptions.length > 0
          ? template.configOptions
          : (previous?.configOptions ?? []),
      modes: template.modes ?? previous?.modes,
      ...(mergedThoughtLevels ? { thoughtLevelByModel: mergedThoughtLevels } : {}),
      ...(availableCommands?.length ? { availableCommands } : {}),
    };
    localStorage.setItem(TEMPLATE_STORAGE_PREFIX + presetId, JSON.stringify(next));
  } catch {
    // 存不了不影响本次使用。
  }
}
