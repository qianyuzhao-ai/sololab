import { describe, expect, it } from "vitest";
import {
  closeOtherTabs,
  closeTabsToRight,
  computeTabDropIndex,
  moveTabByIndex,
  reorderTabById,
  restoreTabOrder,
  type TabRect,
} from "./right-panel-tabs.ts";

const makeTabs = (...ids: string[]) => ids.map((id) => ({ id }));

describe("right-panel-tabs", () => {
  it("moveTabByIndex 与 reorderTabById 能正确左移、右移并处理边界", () => {
    const tabs = makeTabs("a", "b", "c", "d");

    expect(moveTabByIndex(tabs, 0, 2).map((t) => t.id)).toEqual(["b", "c", "a", "d"]);
    expect(moveTabByIndex(tabs, 3, 1).map((t) => t.id)).toEqual(["a", "d", "b", "c"]);
    expect(moveTabByIndex(tabs, 1, 1).map((t) => t.id)).toEqual(["a", "b", "c", "d"]);
    expect(moveTabByIndex(tabs, -1, 2).map((t) => t.id)).toEqual(["a", "b", "c", "d"]);
    expect(moveTabByIndex(tabs, 0, 9).map((t) => t.id)).toEqual(["a", "b", "c", "d"]);

    expect(reorderTabById(tabs, "b", 3).map((t) => t.id)).toEqual(["a", "c", "d", "b"]);
    expect(reorderTabById(tabs, "missing", 0).map((t) => t.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("restoreTabOrder 能按初始顺序恢复，并保留途中新增的标签", () => {
    const reordered = makeTabs("c", "a", "new-tab");
    expect(restoreTabOrder(reordered, ["a", "b", "c"]).map((t) => t.id)).toEqual([
      "a",
      "c",
      "new-tab",
    ]);
  });

  it("computeTabDropIndex 在等宽标签下未过中点不换位、过中点即换位", () => {
    const rects: TabRect[] = [
      { left: 0, width: 100 },
      { left: 104, width: 100 },
      { left: 208, width: 100 },
    ];
    // 拖拽第 0 个（宽 100）：左缘到 50 时右缘 150，未过第 1 个中点 154。
    expect(computeTabDropIndex(rects, 0, 50, 100)).toBe(0);
    // 左缘到 55 时右缘 155 > 154，换到 1；左缘到 160 时右缘 260 > 258，一步跨到 2。
    expect(computeTabDropIndex(rects, 0, 55, 100)).toBe(1);
    expect(computeTabDropIndex(rects, 0, 160, 100)).toBe(2);

    // 拖拽第 2 个向左：左缘 160 未过第 1 个中点 154，左缘 150 < 154 换到 1，左缘 40 < 50 换到 0。
    expect(computeTabDropIndex(rects, 2, 160, 100)).toBe(2);
    expect(computeTabDropIndex(rects, 2, 150, 100)).toBe(1);
    expect(computeTabDropIndex(rects, 2, 40, 100)).toBe(0);
  });

  it("computeTabDropIndex 在宽窄标签混排时换位后同位置不会回弹震荡", () => {
    // 窄标签（50）右拖越过宽标签（150）
    const beforeNarrowRight: TabRect[] = [
      { left: 0, width: 50 },
      { left: 54, width: 150 },
    ];
    // 窄标签右缘 80 + 50 = 130 > 129（宽标签中点），换到下标 1。
    expect(computeTabDropIndex(beforeNarrowRight, 0, 80, 50)).toBe(1);

    // 换位后宽标签挪到前面（0..150，中点 75），窄标签在下标 1。
    const afterNarrowRight: TabRect[] = [
      { left: 0, width: 150 },
      { left: 154, width: 50 },
    ];
    // 同样的 visualLeft = 80 不小于 75，不会立刻回弹回 0。
    expect(computeTabDropIndex(afterNarrowRight, 1, 80, 50)).toBe(1);

    // 宽标签（160）左拖越过最左侧极窄标签（40，中点 20）
    const beforeWideLeft: TabRect[] = [
      { left: 0, width: 40 },
      { left: 44, width: 160 },
    ];
    // 宽标签贴边到 visualLeft = 0 (< 20)，换到下标 0。
    expect(computeTabDropIndex(beforeWideLeft, 1, 0, 160)).toBe(0);

    // 换位后宽标签在 0..160，窄标签在 164..204（中点 184）。
    const afterWideLeft: TabRect[] = [
      { left: 0, width: 160 },
      { left: 164, width: 40 },
    ];
    // 同样的 visualLeft = 0 时右缘 160 < 184，也不会回弹。
    expect(computeTabDropIndex(afterWideLeft, 0, 0, 160)).toBe(0);
  });

  it("closeOtherTabs 与 closeTabsToRight 按浏览器规则保留标签并更新激活项", () => {
    const tabs = makeTabs("a", "b", "c", "d");

    expect(closeOtherTabs(makeTabs("a"), "a")).toBeNull();
    expect(closeOtherTabs(tabs, "missing")).toBeNull();
    expect(closeOtherTabs(tabs, "c")).toEqual({
      tabs: [{ id: "c" }],
      activeTabId: "c",
    });

    expect(closeTabsToRight(tabs, "d", "b")).toBeNull();
    expect(closeTabsToRight(tabs, "missing", "b")).toBeNull();
    expect(closeTabsToRight(tabs, "b", "a")).toEqual({
      tabs: [{ id: "a" }, { id: "b" }],
      activeTabId: "a",
    });
    expect(closeTabsToRight(tabs, "b", "d")).toEqual({
      tabs: [{ id: "a" }, { id: "b" }],
      activeTabId: "b",
    });
  });
});
