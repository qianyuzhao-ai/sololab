/**
 * 标题栏的「后退」「前进」能不能点。
 *
 * 路由库（@tanstack/history）给每条历史记录编了号（state.__TSR_index），
 * 能告诉我们「能不能后退」（编号大于 0），但没有「能不能前进」。前进要自己算：
 * 记下走到过的最远编号。打开新页面（PUSH）会把前面的记录截掉，最远的就是当前这条；
 * 后退、前进、替换当前页面（REPLACE）都不截，最远的不变。当前编号比最远的小，就能前进。
 *
 * 要一直跟踪，不能等标题栏出现了才开始（比如在连接调试页打开了新页面，前进记录也被截掉了），
 * 所以在 router.tsx 建好路由后马上调 trackHistory，整个 App 运行期间只订阅一次。
 */
import type { RouterHistory } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

export type HistoryNav = { canGoBack: boolean; canGoForward: boolean };

const indexOf = (history: RouterHistory) => history.location.state.__TSR_index ?? 0;

/**
 * 根据一次历史变化，算新的「最远编号」。单独拿出来方便测试。
 * 打开新页面会截掉前进记录；其他情况取两者里大的。
 */
export function nextFurthest(furthest: number, index: number, action: string): number {
  return action === "PUSH" ? index : Math.max(furthest, index);
}

let snapshot: HistoryNav = { canGoBack: false, canGoForward: false };
const listeners = new Set<() => void>();

export function trackHistory(history: RouterHistory): void {
  let furthest = indexOf(history);
  const update = () => {
    const index = indexOf(history);
    const next = { canGoBack: index > 0, canGoForward: index < furthest };
    if (next.canGoBack !== snapshot.canGoBack || next.canGoForward !== snapshot.canGoForward) {
      snapshot = next;
      for (const listener of listeners) listener();
    }
  };
  history.subscribe(({ action }) => {
    furthest = nextFurthest(furthest, indexOf(history), action.type);
    update();
  });
  update();
}

export function useHistoryNav(): HistoryNav {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
  );
}
