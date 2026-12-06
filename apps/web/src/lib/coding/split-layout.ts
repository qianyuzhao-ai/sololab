import type { AgentPresetId } from "@sololab/desktop/api";

export const MAX_SPLIT_PANES = 4;
export const SPLIT_LAYOUT_STORAGE_KEY = "sololab.coding.splitLayout.v1";

export type SplitDirection = "horizontal" | "vertical";
export type DropZone = "left" | "right" | "top" | "bottom" | "center";
export type SplitPosition = Exclude<DropZone, "center">;

export type ChatPaneSessionContent = {
  kind: "session";
  sessionId: string;
  cwd: string;
  project?: string;
  presetId?: AgentPresetId;
};

export type ChatPaneDraftContent = {
  kind: "draft";
  key: string;
  project: string | null;
  presetId: AgentPresetId;
  modeOverride?: string;
};

export type ChatPaneEmptyContent = {
  kind: "empty";
};

export type ChatPaneContent = ChatPaneSessionContent | ChatPaneDraftContent | ChatPaneEmptyContent;

export type ChatPane = {
  id: string;
  content: ChatPaneContent;
  /** 草稿刚发出首条消息转为正式会话时保留同一个 key，避免输入框闪烁重建。 */
  boundDraft?: { key: string; sessionId: string };
};

export type SplitLeafNode = {
  type: "leaf";
  paneId: string;
};

export type SplitBranchNode = {
  type: "split";
  id: string;
  direction: SplitDirection;
  sizes: [number, number];
  children: [SplitLayoutNode, SplitLayoutNode];
};

export type SplitLayoutNode = SplitLeafNode | SplitBranchNode;

export type SplitWorkspaceState = {
  root: SplitLayoutNode;
  panes: Record<string, ChatPane>;
  focusedPaneId: string;
};

export type PersistedSplitLayout = {
  version: 1;
  root: SplitLayoutNode;
  panes: Record<string, Omit<ChatPane, "boundDraft">>;
  focusedPaneId: string;
};

export function createInitialWorkspace(pane: ChatPane): SplitWorkspaceState {
  return {
    root: { type: "leaf", paneId: pane.id },
    panes: { [pane.id]: pane },
    focusedPaneId: pane.id,
  };
}

export function countPanes(node: SplitLayoutNode): number {
  if (node.type === "leaf") return 1;
  return countPanes(node.children[0]) + countPanes(node.children[1]);
}

/** 按从左到右、从上到下的前序收集所有窗格 ID。 */
export function collectPaneIds(node: SplitLayoutNode): string[] {
  if (node.type === "leaf") return [node.paneId];
  return [...collectPaneIds(node.children[0]), ...collectPaneIds(node.children[1])];
}

export function getFocusedPane(state: SplitWorkspaceState): ChatPane | undefined {
  return state.panes[state.focusedPaneId];
}

export function findPaneBySessionId(
  state: SplitWorkspaceState,
  sessionId: string,
): ChatPane | undefined {
  for (const paneId of collectPaneIds(state.root)) {
    const pane = state.panes[paneId];
    if (pane?.content.kind === "session" && pane.content.sessionId === sessionId) {
      return pane;
    }
  }
  return undefined;
}

export function getVisibleSessionIds(state: SplitWorkspaceState): Set<string> {
  const ids = new Set<string>();
  for (const paneId of collectPaneIds(state.root)) {
    const pane = state.panes[paneId];
    if (pane?.content.kind === "session") {
      ids.add(pane.content.sessionId);
    }
  }
  return ids;
}

export function setFocusedPane(state: SplitWorkspaceState, paneId: string): SplitWorkspaceState {
  if (state.focusedPaneId === paneId || !state.panes[paneId]) return state;
  return { ...state, focusedPaneId: paneId };
}

function sameSessionContent(a: ChatPaneSessionContent, b: ChatPaneSessionContent): boolean {
  return (
    a.sessionId === b.sessionId &&
    a.cwd === b.cwd &&
    a.project === b.project &&
    a.presetId === b.presetId
  );
}

/**
 * 在指定窗格打开会话。
 * 如果该会话已经在别的分屏里开着，不重复打开两份，直接更新元数据并把焦点切过去。
 */
export function openSessionInPane(
  state: SplitWorkspaceState,
  targetPaneId: string,
  session: Omit<ChatPaneSessionContent, "kind">,
): { state: SplitWorkspaceState; targetPaneId: string; alreadyOpen: boolean } {
  const nextContent: ChatPaneSessionContent = { kind: "session", ...session };
  const existing = findPaneBySessionId(state, session.sessionId);
  if (existing) {
    const prevContent = existing.content as ChatPaneSessionContent;
    const contentChanged = !sameSessionContent(prevContent, nextContent);
    if (!contentChanged && state.focusedPaneId === existing.id) {
      return { state, targetPaneId: existing.id, alreadyOpen: true };
    }
    const nextPane: ChatPane = contentChanged
      ? { id: existing.id, content: nextContent }
      : existing;
    return {
      state: {
        ...state,
        panes: contentChanged ? { ...state.panes, [existing.id]: nextPane } : state.panes,
        focusedPaneId: existing.id,
      },
      targetPaneId: existing.id,
      alreadyOpen: true,
    };
  }

  const target = state.panes[targetPaneId];
  if (!target) {
    return { state, targetPaneId: state.focusedPaneId, alreadyOpen: false };
  }

  return {
    state: {
      ...state,
      panes: {
        ...state.panes,
        [targetPaneId]: { id: targetPaneId, content: nextContent },
      },
      focusedPaneId: targetPaneId,
    },
    targetPaneId,
    alreadyOpen: false,
  };
}

export function openDraftInPane(
  state: SplitWorkspaceState,
  targetPaneId: string,
  draft: Omit<ChatPaneDraftContent, "kind">,
): SplitWorkspaceState {
  if (!state.panes[targetPaneId]) return state;
  return {
    ...state,
    panes: {
      ...state.panes,
      [targetPaneId]: {
        id: targetPaneId,
        content: { kind: "draft", ...draft },
      },
    },
    focusedPaneId: targetPaneId,
  };
}

export function updatePaneDraft(
  state: SplitWorkspaceState,
  paneId: string,
  updater: (draft: ChatPaneDraftContent) => ChatPaneDraftContent,
): SplitWorkspaceState {
  const pane = state.panes[paneId];
  if (pane?.content.kind !== "draft") return state;
  const nextDraft = updater(pane.content);
  if (nextDraft === pane.content) return state;
  return {
    ...state,
    panes: {
      ...state.panes,
      [paneId]: { ...pane, content: nextDraft },
    },
  };
}

export function bindDraftToSession(
  state: SplitWorkspaceState,
  paneId: string,
  session: Omit<ChatPaneSessionContent, "kind">,
  draftKey?: string,
): SplitWorkspaceState {
  const pane = state.panes[paneId];
  if (!pane) return state;
  return {
    ...state,
    panes: {
      ...state.panes,
      [paneId]: {
        id: paneId,
        content: { kind: "session", ...session },
        ...(draftKey ? { boundDraft: { key: draftKey, sessionId: session.sessionId } } : {}),
      },
    },
  };
}

export function setEmptyInPane(state: SplitWorkspaceState, paneId: string): SplitWorkspaceState {
  const pane = state.panes[paneId];
  if (!pane) return state;
  if (pane.content.kind === "empty" && !pane.boundDraft) return state;
  return {
    ...state,
    panes: {
      ...state.panes,
      [paneId]: { id: paneId, content: { kind: "empty" } },
    },
  };
}

function directionForPosition(position: SplitPosition): SplitDirection {
  return position === "left" || position === "right" ? "horizontal" : "vertical";
}

function replaceLeafWithSplit(
  node: SplitLayoutNode,
  targetPaneId: string,
  position: SplitPosition,
  insertedPaneId: string,
  newSplitId: string,
): { node: SplitLayoutNode; replaced: boolean } {
  if (node.type === "leaf") {
    if (node.paneId !== targetPaneId) return { node, replaced: false };
    const insertedLeaf: SplitLeafNode = { type: "leaf", paneId: insertedPaneId };
    const firstIsInserted = position === "left" || position === "top";
    return {
      replaced: true,
      node: {
        type: "split",
        id: newSplitId,
        direction: directionForPosition(position),
        sizes: [50, 50],
        children: firstIsInserted ? [insertedLeaf, node] : [node, insertedLeaf],
      },
    };
  }
  const left = replaceLeafWithSplit(
    node.children[0],
    targetPaneId,
    position,
    insertedPaneId,
    newSplitId,
  );
  if (left.replaced) {
    return {
      replaced: true,
      node: { ...node, children: [left.node, node.children[1]] },
    };
  }
  const right = replaceLeafWithSplit(
    node.children[1],
    targetPaneId,
    position,
    insertedPaneId,
    newSplitId,
  );
  if (right.replaced) {
    return {
      replaced: true,
      node: { ...node, children: [node.children[0], right.node] },
    };
  }
  return { node, replaced: false };
}

/** 摘掉一个叶子窗格，顺手把只剩单个孩子的父节点折叠起来，自动回收空间。 */
function detachLeaf(node: SplitLayoutNode, paneId: string): SplitLayoutNode | null {
  if (node.type === "leaf") {
    return node.paneId === paneId ? null : node;
  }
  const left = detachLeaf(node.children[0], paneId);
  const right = detachLeaf(node.children[1], paneId);
  if (left === null) return right;
  if (right === null) return left;
  if (left === node.children[0] && right === node.children[1]) return node;
  return { ...node, children: [left, right] };
}

function swapLeafIds(node: SplitLayoutNode, paneA: string, paneB: string): SplitLayoutNode {
  if (node.type === "leaf") {
    if (node.paneId === paneA) return { type: "leaf", paneId: paneB };
    if (node.paneId === paneB) return { type: "leaf", paneId: paneA };
    return node;
  }
  const left = swapLeafIds(node.children[0], paneA, paneB);
  const right = swapLeafIds(node.children[1], paneA, paneB);
  if (left === node.children[0] && right === node.children[1]) return node;
  return { ...node, children: [left, right] };
}

/**
 * 把目标窗格拆成两半并放入新窗格。
 * 如果要放进来的会话已经在别的分屏开着，改为把那个分屏挪过来，避免重复打开两份。
 */
export function splitPane(
  state: SplitWorkspaceState,
  targetPaneId: string,
  position: SplitPosition,
  newPane: ChatPane,
  newSplitId: string,
): SplitWorkspaceState {
  if (newPane.content.kind === "session") {
    const existing = findPaneBySessionId(state, newPane.content.sessionId);
    if (existing) {
      const nextContent = newPane.content;
      const updatedState = sameSessionContent(
        existing.content as ChatPaneSessionContent,
        nextContent,
      )
        ? state
        : {
            ...state,
            panes: {
              ...state.panes,
              [existing.id]: { id: existing.id, content: nextContent },
            },
          };
      return movePane(updatedState, existing.id, targetPaneId, position, newSplitId);
    }
  }

  if (countPanes(state.root) >= MAX_SPLIT_PANES) return state;
  if (!state.panes[targetPaneId] || state.panes[newPane.id]) return state;

  const { node: nextRoot, replaced } = replaceLeafWithSplit(
    state.root,
    targetPaneId,
    position,
    newPane.id,
    newSplitId,
  );
  if (!replaced) return state;

  return {
    root: nextRoot,
    panes: { ...state.panes, [newPane.id]: newPane },
    focusedPaneId: newPane.id,
  };
}

export function closePane(state: SplitWorkspaceState, paneId: string): SplitWorkspaceState {
  const ordered = collectPaneIds(state.root);
  const index = ordered.indexOf(paneId);
  if (ordered.length <= 1 || index < 0) return state;

  const nextRoot = detachLeaf(state.root, paneId);
  if (!nextRoot) return state;

  const nextPanes = { ...state.panes };
  delete nextPanes[paneId];

  const nextFocusedId =
    state.focusedPaneId === paneId
      ? (ordered[index + 1] ?? ordered[index - 1] ?? collectPaneIds(nextRoot)[0] ?? "")
      : state.focusedPaneId;

  return {
    root: nextRoot,
    panes: nextPanes,
    focusedPaneId: nextFocusedId,
  };
}

export function collapseToSinglePane(
  state: SplitWorkspaceState,
  keepPaneId = state.focusedPaneId,
): SplitWorkspaceState {
  if (countPanes(state.root) <= 1) return state;
  const keepPane = state.panes[keepPaneId] ?? getFocusedPane(state);
  if (!keepPane) return state;
  return {
    root: { type: "leaf", paneId: keepPane.id },
    panes: { [keepPane.id]: keepPane },
    focusedPaneId: keepPane.id,
  };
}

/**
 * 拖动已有窗格到另一个窗格：
 * - center：两窗格直接互换位置，原有分屏比例不变；
 * - 四边：先把源窗格从旧位置摘掉（自动折叠旧父节点），再拼到目标窗格对应一侧，满 4 屏也能自由重排。
 */
export function movePane(
  state: SplitWorkspaceState,
  sourcePaneId: string,
  targetPaneId: string,
  zone: DropZone,
  newSplitId: string,
): SplitWorkspaceState {
  if (!state.panes[sourcePaneId] || !state.panes[targetPaneId]) return state;
  if (sourcePaneId === targetPaneId) {
    return setFocusedPane(state, sourcePaneId);
  }

  if (zone === "center") {
    const swappedRoot = swapLeafIds(state.root, sourcePaneId, targetPaneId);
    return {
      ...state,
      root: swappedRoot,
      focusedPaneId: sourcePaneId,
    };
  }

  const detachedRoot = detachLeaf(state.root, sourcePaneId);
  if (!detachedRoot) return state;

  const { node: nextRoot, replaced } = replaceLeafWithSplit(
    detachedRoot,
    targetPaneId,
    zone,
    sourcePaneId,
    newSplitId,
  );
  if (!replaced) return state;

  return {
    ...state,
    root: nextRoot,
    focusedPaneId: sourcePaneId,
  };
}

function normalizePairSizes(raw: [number, number]): [number, number] | null {
  const [rawA, rawB] = raw;
  if (!Number.isFinite(rawA) || !Number.isFinite(rawB) || rawA <= 0 || rawB <= 0) {
    return null;
  }
  const total = rawA + rawB;
  if (!Number.isFinite(total) || total <= 0) return null;
  const first = Math.round((rawA / total) * 100 * 10) / 10;
  const second = Math.round((100 - first) * 10) / 10;
  if (first <= 0 || second <= 0) return null;
  return [first, second];
}

function updateBranchSizesInNode(
  node: SplitLayoutNode,
  splitId: string,
  sizes: [number, number],
): SplitLayoutNode {
  if (node.type === "leaf") return node;
  if (node.id === splitId) {
    if (node.sizes[0] === sizes[0] && node.sizes[1] === sizes[1]) return node;
    return { ...node, sizes };
  }
  const left = updateBranchSizesInNode(node.children[0], splitId, sizes);
  const right = updateBranchSizesInNode(node.children[1], splitId, sizes);
  if (left === node.children[0] && right === node.children[1]) return node;
  return { ...node, children: [left, right] };
}

export function updateBranchSizes(
  state: SplitWorkspaceState,
  splitId: string,
  sizes: [number, number],
): SplitWorkspaceState {
  const normalized = normalizePairSizes(sizes);
  if (!normalized) return state;
  const nextRoot = updateBranchSizesInNode(state.root, splitId, normalized);
  if (nextRoot === state.root) return state;
  return { ...state, root: nextRoot };
}

/**
 * 根据指针在目标窗格内的归一化坐标 (0~1) 计算落点区域：
 * - 不能继续分屏时统一落回 center（替换为当前项）；
 * - 中心 30%×30% 归为 center（替换/互换），外围 91% 面积按离哪条边最近决定四向分屏，拖拽手感更稳。
 */
export function resolveDropZone({
  relX,
  relY,
  canSplit,
  allowCenter = true,
}: {
  relX: number;
  relY: number;
  canSplit: boolean;
  allowCenter?: boolean;
}): DropZone {
  if (!canSplit) return "center";
  const x = Number.isFinite(relX) ? Math.min(1, Math.max(0, relX)) : 0.5;
  const y = Number.isFinite(relY) ? Math.min(1, Math.max(0, relY)) : 0.5;
  if (allowCenter && x >= 0.35 && x <= 0.65 && y >= 0.35 && y <= 0.65) {
    return "center";
  }
  const candidates: Array<{ zone: SplitPosition; dist: number }> = [
    { zone: "top", dist: y },
    { zone: "bottom", dist: 1 - y },
    { zone: "left", dist: x },
    { zone: "right", dist: 1 - x },
  ];
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0]?.zone ?? "right";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function serializeSplitLayout(state: SplitWorkspaceState): PersistedSplitLayout {
  const panes: Record<string, Omit<ChatPane, "boundDraft">> = {};
  for (const paneId of collectPaneIds(state.root)) {
    const pane = state.panes[paneId];
    if (pane) {
      panes[paneId] = {
        id: pane.id,
        content: pane.content,
      };
    }
  }
  return {
    version: 1,
    root: state.root,
    panes,
    focusedPaneId: state.focusedPaneId,
  };
}

export type DeserializeSplitLayoutOptions = {
  validPresetIds: ReadonlySet<AgentPresetId>;
  defaultPresetId: AgentPresetId;
  resolveDraftPresetId: (project?: string | null) => AgentPresetId;
  createDraftKey: () => string;
  createSplitId?: () => string;
};

export function deserializeSplitLayout(
  raw: unknown,
  options: DeserializeSplitLayoutOptions,
): SplitWorkspaceState | null {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.panes)) return null;

  const rawPanes = raw.panes;
  const seenPaneIds = new Set<string>();
  const seenSessionIds = new Set<string>();
  const cleanPanes: Record<string, ChatPane> = {};
  let remainingBudget = MAX_SPLIT_PANES;

  const sanitizeNode = (node: unknown): SplitLayoutNode | null => {
    if (remainingBudget <= 0 || !isRecord(node)) return null;

    if (node.type === "leaf") {
      if (typeof node.paneId !== "string" || !node.paneId || seenPaneIds.has(node.paneId)) {
        return null;
      }
      const rawPane = rawPanes[node.paneId];
      if (!isRecord(rawPane) || !isRecord(rawPane.content)) return null;
      const content = rawPane.content;

      let cleanContent: ChatPaneContent | undefined;
      if (content.kind === "session") {
        if (typeof content.sessionId !== "string" || !content.sessionId) return null;
        if (typeof content.cwd !== "string" || !content.cwd) return null;
        if (seenSessionIds.has(content.sessionId)) return null;
        let presetId: AgentPresetId | undefined;
        if (content.presetId !== undefined) {
          if (typeof content.presetId !== "string") return null;
          if (!options.validPresetIds.has(content.presetId as AgentPresetId)) return null;
          presetId = content.presetId as AgentPresetId;
        }
        seenSessionIds.add(content.sessionId);
        cleanContent = {
          kind: "session",
          sessionId: content.sessionId,
          cwd: content.cwd,
          ...(typeof content.project === "string" ? { project: content.project } : {}),
          ...(presetId ? { presetId } : {}),
        };
      } else if (content.kind === "draft") {
        const project = typeof content.project === "string" ? content.project : null;
        const rawPreset =
          typeof content.presetId === "string" &&
          options.validPresetIds.has(content.presetId as AgentPresetId)
            ? (content.presetId as AgentPresetId)
            : options.resolveDraftPresetId(project);
        const key =
          typeof content.key === "string" && content.key ? content.key : options.createDraftKey();
        cleanContent = {
          kind: "draft",
          key,
          project,
          presetId: rawPreset ?? options.defaultPresetId,
          ...(typeof content.modeOverride === "string"
            ? { modeOverride: content.modeOverride }
            : {}),
        };
      } else if (content.kind === "empty") {
        cleanContent = { kind: "empty" };
      }

      if (!cleanContent) return null;
      seenPaneIds.add(node.paneId);
      remainingBudget -= 1;
      cleanPanes[node.paneId] = { id: node.paneId, content: cleanContent };
      return { type: "leaf", paneId: node.paneId };
    }

    if (node.type === "split" && Array.isArray(node.children) && node.children.length === 2) {
      const direction: SplitDirection | null =
        node.direction === "horizontal" || node.direction === "vertical" ? node.direction : null;
      if (!direction) return null;

      const left = sanitizeNode(node.children[0]);
      const right = sanitizeNode(node.children[1]);
      if (!left) return right;
      if (!right) return left;

      const rawSizes =
        Array.isArray(node.sizes) && node.sizes.length === 2
          ? ([Number(node.sizes[0]), Number(node.sizes[1])] as [number, number])
          : ([50, 50] as [number, number]);
      const sizes = normalizePairSizes(rawSizes) ?? ([50, 50] as [number, number]);
      const id =
        typeof node.id === "string" && node.id
          ? node.id
          : (options.createSplitId?.() ?? crypto.randomUUID());

      return {
        type: "split",
        id,
        direction,
        sizes,
        children: [left, right],
      };
    }

    return null;
  };

  const sanitizedRoot = sanitizeNode(raw.root);
  if (!sanitizedRoot) return null;

  const paneIds = collectPaneIds(sanitizedRoot);
  if (paneIds.length === 0) return null;

  const focusedPaneId =
    typeof raw.focusedPaneId === "string" && cleanPanes[raw.focusedPaneId]
      ? raw.focusedPaneId
      : (paneIds[0] as string);

  return {
    root: sanitizedRoot,
    panes: cleanPanes,
    focusedPaneId,
  };
}

export function readPersistedSplitLayout(storage?: Storage): unknown {
  try {
    const store = storage ?? globalThis.localStorage;
    const raw = store?.getItem(SPLIT_LAYOUT_STORAGE_KEY);
    if (!raw) return undefined;
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

export function writePersistedSplitLayout(state: SplitWorkspaceState, storage?: Storage): void {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) return;
    store.setItem(SPLIT_LAYOUT_STORAGE_KEY, JSON.stringify(serializeSplitLayout(state)));
  } catch {
    // 存储不可用时只在本次打开里保持分屏布局。
  }
}

export function clearPersistedSplitLayout(storage?: Storage): void {
  try {
    const store = storage ?? globalThis.localStorage;
    store?.removeItem(SPLIT_LAYOUT_STORAGE_KEY);
  } catch {
    // 忽略。
  }
}
