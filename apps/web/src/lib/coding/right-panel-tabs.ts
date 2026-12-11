import { t } from "../i18n/index.ts";

export type TabRect = {
  left: number;
  width: number;
};

export type RightTabKind = "blank" | "terminal" | "git" | "browser" | "files" | "notes" | "canvas";

export type RightTab =
  | { id: string; kind: "blank" }
  | { id: string; kind: "terminal"; project: string; title?: string; command?: string }
  | { id: string; kind: "git"; refreshNonce: number; initialView?: "uncommitted" | "history" }
  | {
      id: string;
      kind: "browser";
      project?: string;
      initialUrl?: string;
      title?: string;
      url?: string;
      loading?: boolean;
    }
  | { id: string; kind: "files"; project: string }
  | {
      id: string;
      kind: "notes";
      initialPageId?: string | null;
      initialListOpen?: boolean;
      pageId?: string;
      title?: string;
      icon?: string | null;
    }
  | {
      id: string;
      kind: "canvas";
      initialCanvasId?: string;
      initialListOpen?: boolean;
      avoidCanvasIds?: string[];
      canvasId?: string;
      title?: string;
    };

export type OpenFeatureOptions = {
  id?: string;
  project?: string;
  url?: string;
  title?: string;
  command?: string;
  activate?: boolean;
  initialView?: "uncommitted" | "history";
  forceNew?: boolean;
  pageId?: string;
  canvasId?: string;
};

export type RightPanelState = {
  tabs: RightTab[];
  activeTabId: string;
};

function hostOf(url: string) {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

export { hostOf };

function replaceActiveBlankOrAppend(
  prev: RightPanelState,
  newTab: RightTab,
  activate: boolean,
): RightPanelState {
  const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
  if (activate && activeTab?.kind === "blank") {
    return {
      tabs: prev.tabs.map((tab) => (tab.id === activeTab.id ? newTab : tab)),
      activeTabId: newTab.id,
    };
  }
  return {
    tabs: [...prev.tabs, newTab],
    activeTabId: activate ? newTab.id : prev.activeTabId,
  };
}

function focusExistingTab(
  prev: RightPanelState,
  existingId: string,
  activate: boolean,
  updatedTab?: RightTab,
): RightPanelState {
  const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
  const dropBlankId =
    activate && activeTab?.kind === "blank" && activeTab.id !== existingId && prev.tabs.length > 1
      ? activeTab.id
      : undefined;
  const tabs = prev.tabs
    .filter((tab) => tab.id !== dropBlankId)
    .map((tab) => (tab.id === existingId && updatedTab ? updatedTab : tab));
  return {
    tabs,
    activeTabId: activate ? existingId : prev.activeTabId,
  };
}

/**
 * 在右侧栏打开指定功能页：
 * - `forceNew: true`（用户主动从启动器新建或在列表右键「在新标签页打开」）一律新建或替换当前空白页；
 * - 外部上下文跳转（不传 `forceNew`）优先聚焦已有匹配标签，避免重复刷屏。
 */
export function openRightPanelFeature(
  prev: RightPanelState,
  kind: Exclude<RightTabKind, "blank">,
  options?: OpenFeatureOptions,
  createId: () => string = () => crypto.randomUUID(),
): RightPanelState {
  const targetProject = options?.project;
  const activate = options?.activate !== false;
  const forceNew = options?.forceNew === true;

  if (kind === "terminal") {
    if (!targetProject) return prev;
    if (forceNew || options?.command) {
      return replaceActiveBlankOrAppend(
        prev,
        {
          id: options?.id ?? createId(),
          kind: "terminal",
          project: targetProject,
          title: options?.title,
          ...(options?.command ? { command: options.command } : {}),
        },
        activate,
      );
    }
    const existing = prev.tabs.find(
      (tab): tab is Extract<RightTab, { kind: "terminal" }> =>
        tab.kind === "terminal" && tab.project === targetProject,
    );
    if (existing) return focusExistingTab(prev, existing.id, activate);
    return replaceActiveBlankOrAppend(
      prev,
      {
        id: createId(),
        kind: "terminal",
        project: targetProject,
        title: options?.title,
      },
      activate,
    );
  }

  if (kind === "browser") {
    const requestedId = options?.id;
    const activeTab = prev.tabs.find((tab) => tab.id === prev.activeTabId);
    if (requestedId) {
      const existing = prev.tabs.find((tab) => tab.id === requestedId);
      if (existing) {
        const updated =
          existing.kind === "browser" && options?.url && !existing.url && !existing.initialUrl
            ? { ...existing, initialUrl: options.url }
            : undefined;
        return focusExistingTab(prev, existing.id, activate, updated);
      }
      if (activate && activeTab?.kind === "browser" && !activeTab.url && !activeTab.initialUrl) {
        const replacement: RightTab = {
          id: requestedId,
          kind: "browser",
          project: targetProject,
          initialUrl: options?.url,
        };
        return {
          tabs: prev.tabs.map((tab) => (tab.id === activeTab.id ? replacement : tab)),
          activeTabId: requestedId,
        };
      }
      return replaceActiveBlankOrAppend(
        prev,
        {
          id: requestedId,
          kind: "browser",
          project: targetProject,
          initialUrl: options?.url,
        },
        activate,
      );
    }

    if (
      !forceNew &&
      options?.url &&
      activeTab?.kind === "browser" &&
      activeTab.project === targetProject &&
      !activeTab.url &&
      !activeTab.initialUrl
    ) {
      return {
        ...prev,
        tabs: prev.tabs.map((tab) =>
          tab.id === activeTab.id && tab.kind === "browser"
            ? { ...tab, initialUrl: options.url }
            : tab,
        ),
      };
    }
    if (!forceNew && !options?.url) {
      const existing = prev.tabs.find(
        (tab): tab is Extract<RightTab, { kind: "browser" }> => tab.kind === "browser",
      );
      if (existing) return focusExistingTab(prev, existing.id, activate);
    }
    return replaceActiveBlankOrAppend(
      prev,
      {
        id: createId(),
        kind: "browser",
        project: targetProject,
        initialUrl: options?.url,
      },
      activate,
    );
  }

  if (kind === "files") {
    if (!targetProject) return prev;
    if (!forceNew) {
      const existing = prev.tabs.find(
        (tab): tab is Extract<RightTab, { kind: "files" }> =>
          tab.kind === "files" && tab.project === targetProject,
      );
      if (existing) return focusExistingTab(prev, existing.id, activate);
    }
    return replaceActiveBlankOrAppend(
      prev,
      { id: createId(), kind: "files", project: targetProject },
      activate,
    );
  }

  if (kind === "git") {
    if (!forceNew) {
      const existing = prev.tabs.find(
        (tab): tab is Extract<RightTab, { kind: "git" }> => tab.kind === "git",
      );
      if (existing) {
        return focusExistingTab(prev, existing.id, activate, {
          ...existing,
          refreshNonce: existing.refreshNonce + 1,
          ...(options?.initialView ? { initialView: options.initialView } : {}),
        });
      }
    }
    return replaceActiveBlankOrAppend(
      prev,
      {
        id: createId(),
        kind: "git",
        refreshNonce: 1,
        ...(options?.initialView ? { initialView: options.initialView } : {}),
      },
      activate,
    );
  }

  if (kind === "notes") {
    if (!forceNew) {
      const existing = options?.pageId
        ? prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "notes" }> =>
              tab.kind === "notes" && tab.pageId === options.pageId,
          )
        : prev.tabs.find(
            (tab): tab is Extract<RightTab, { kind: "notes" }> => tab.kind === "notes",
          );
      if (existing) return focusExistingTab(prev, existing.id, activate);
    }
    const hasNotesTab = prev.tabs.some((tab) => tab.kind === "notes");
    const newNotesTab: Extract<RightTab, { kind: "notes" }> = options?.pageId
      ? {
          id: createId(),
          kind: "notes",
          initialPageId: options.pageId,
          pageId: options.pageId,
        }
      : hasNotesTab
        ? {
            id: createId(),
            kind: "notes",
            initialPageId: null,
            initialListOpen: true,
          }
        : {
            id: createId(),
            kind: "notes",
          };
    return replaceActiveBlankOrAppend(prev, newNotesTab, activate);
  }

  if (!forceNew) {
    const existing = options?.canvasId
      ? prev.tabs.find(
          (tab): tab is Extract<RightTab, { kind: "canvas" }> =>
            tab.kind === "canvas" && tab.canvasId === options.canvasId,
        )
      : prev.tabs.find(
          (tab): tab is Extract<RightTab, { kind: "canvas" }> => tab.kind === "canvas",
        );
    if (existing) return focusExistingTab(prev, existing.id, activate);
  }
  const existingCanvasTabs = prev.tabs.filter(
    (tab): tab is Extract<RightTab, { kind: "canvas" }> => tab.kind === "canvas",
  );
  let newCanvasTab: Extract<RightTab, { kind: "canvas" }>;
  if (options?.canvasId) {
    newCanvasTab = {
      id: createId(),
      kind: "canvas",
      initialCanvasId: options.canvasId,
      canvasId: options.canvasId,
    };
  } else if (existingCanvasTabs.length > 0) {
    const avoidCanvasIds = [
      ...new Set(
        existingCanvasTabs.map((tab) => tab.canvasId).filter((id): id is string => Boolean(id)),
      ),
    ];
    newCanvasTab = {
      id: createId(),
      kind: "canvas",
      initialListOpen: true,
      ...(avoidCanvasIds.length > 0 ? { avoidCanvasIds } : {}),
    };
  } else {
    newCanvasTab = { id: createId(), kind: "canvas" };
  }
  return replaceActiveBlankOrAppend(prev, newCanvasTab, activate);
}

/** 多个 Git 标签页时追加序号，方便区分。 */
export function formatGitTabLabel(tabs: readonly RightTab[], tabId: string): string {
  const gitTabs = tabs.filter((tab) => tab.kind === "git");
  if (gitTabs.length <= 1) return "Git";
  const index = gitTabs.findIndex((tab) => tab.id === tabId);
  return index >= 0 ? `Git ${index + 1}` : "Git";
}

/** 多个文件标签页时：不同项目显示目录名，同项目多开时追加序号。 */
export function formatFilesTabLabel(
  tabs: readonly RightTab[],
  tab: Extract<RightTab, { kind: "files" }>,
): string {
  const filesTabs = tabs.filter(
    (item): item is Extract<RightTab, { kind: "files" }> => item.kind === "files",
  );
  const dirName = tab.project.split("/").filter(Boolean).at(-1);
  const base = filesTabs.length > 1 && dirName ? dirName : t("coding.rightPanel.tab.files");
  const sameProjectTabs = filesTabs.filter((item) => item.project === tab.project);
  if (sameProjectTabs.length <= 1) return base;
  const index = sameProjectTabs.findIndex((item) => item.id === tab.id);
  return index >= 0 ? `${base} ${index + 1}` : base;
}

/** 把数组里的元素从 fromIndex 挪到 toIndex，索引越界或原地不动时返回原顺序拷贝。 */
export function moveTabByIndex<T>(tabs: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tabs.length ||
    toIndex >= tabs.length ||
    fromIndex === toIndex
  ) {
    return [...tabs];
  }
  const next = [...tabs];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return [...tabs];
  next.splice(toIndex, 0, moved);
  return next;
}

/** 按标签 id 把它挪到目标下标位置。 */
export function reorderTabById<T extends { id: string }>(
  tabs: readonly T[],
  tabId: string,
  toIndex: number,
): T[] {
  const fromIndex = tabs.findIndex((tab) => tab.id === tabId);
  if (fromIndex < 0) return [...tabs];
  return moveTabByIndex(tabs, fromIndex, toIndex);
}

/**
 * 按拖拽前的 id 顺序还原标签排列（比如按 Esc 取消拖拽）。
 * 期间被关掉的标签会忽略，新冒出来的标签留在末尾。
 */
export function restoreTabOrder<T extends { id: string }>(
  tabs: readonly T[],
  initialOrder: readonly string[],
): T[] {
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const restored: T[] = [];
  const seen = new Set<string>();
  for (const id of initialOrder) {
    const tab = byId.get(id);
    if (!tab || seen.has(id)) continue;
    restored.push(tab);
    seen.add(id);
  }
  for (const tab of tabs) {
    if (!seen.has(tab.id)) restored.push(tab);
  }
  return restored;
}

/**
 * 根据拖拽中标签的左边缘与宽度，算它此刻应该排到第几个。
 *
 * 向左拖时拿自己的左边缘去跨左边标签的中点，向右拖时拿自己的右边缘去跨右边标签的中点。
 * 这样就算相邻两个标签一宽一窄，换位之后同一位置也不会马上判定回弹抖动，宽标签也能一路拖到最左边。
 */
export function computeTabDropIndex(
  rects: readonly TabRect[],
  draggedIndex: number,
  visualLeft: number,
  draggedWidth: number,
): number {
  if (rects.length <= 1 || draggedIndex < 0 || draggedIndex >= rects.length) {
    return draggedIndex;
  }

  let target = draggedIndex;
  for (let i = draggedIndex - 1; i >= 0; i -= 1) {
    const candidate = rects[i];
    if (!candidate) break;
    const midpoint = candidate.left + candidate.width / 2;
    if (visualLeft < midpoint) {
      target = i;
    } else {
      break;
    }
  }

  if (target !== draggedIndex) return target;

  const visualRight = visualLeft + draggedWidth;
  for (let i = draggedIndex + 1; i < rects.length; i += 1) {
    const candidate = rects[i];
    if (!candidate) break;
    const midpoint = candidate.left + candidate.width / 2;
    if (visualRight > midpoint) {
      target = i;
    } else {
      break;
    }
  }

  return target;
}

/** 关闭除 keepId 以外的所有标签，并把 keepId 设为当前激活项；只剩它一个或找不到时返回 null。 */
export function closeOtherTabs<T extends { id: string }>(
  tabs: readonly T[],
  keepId: string,
): { tabs: T[]; activeTabId: string } | null {
  if (tabs.length <= 1) return null;
  const target = tabs.find((tab) => tab.id === keepId);
  if (!target) return null;
  return { tabs: [target], activeTabId: target.id };
}

/** 关闭 pivotId 右侧的所有标签；如果当前激活项也被关掉了，就切到 pivotId。 */
export function closeTabsToRight<T extends { id: string }>(
  tabs: readonly T[],
  pivotId: string,
  activeTabId: string,
): { tabs: T[]; activeTabId: string } | null {
  const index = tabs.findIndex((tab) => tab.id === pivotId);
  if (index < 0 || index >= tabs.length - 1) return null;
  const remaining = tabs.slice(0, index + 1);
  const keepActive = remaining.some((tab) => tab.id === activeTabId);
  return {
    tabs: remaining,
    activeTabId: keepActive ? activeTabId : pivotId,
  };
}
