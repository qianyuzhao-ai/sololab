export type TabRect = {
  left: number;
  width: number;
};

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
