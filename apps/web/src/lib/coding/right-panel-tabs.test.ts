import { describe, expect, it } from "vitest";
import {
  closeOtherTabs,
  closeTabsToRight,
  computeTabDropIndex,
  formatFilesTabLabel,
  formatGitTabLabel,
  moveTabByIndex,
  openRightPanelFeature,
  type RightPanelState,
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

  it("openRightPanelFeature 支持笔记多开、带 pageId 新开及第 2 个笔记默认不重复打开同页", () => {
    let seq = 0;
    const nextId = () => `id-${++seq}`;

    // 首次从启动器开笔记：替换空白页，不传 initialPageId / initialListOpen（沿用上次打开页与偏好）。
    const initial: RightPanelState = {
      tabs: [{ id: "blank-1", kind: "blank" }],
      activeTabId: "blank-1",
    };
    const afterFirst = openRightPanelFeature(initial, "notes", { forceNew: true }, nextId);
    expect(afterFirst).toEqual({
      tabs: [{ id: "id-1", kind: "notes" }],
      activeTabId: "id-1",
    });

    // 点 + 新建空白页后再开第 2 个笔记：替换空白页而不跳回第 1 个，且 initialPageId: null + initialListOpen: true。
    const withBlank: RightPanelState = {
      tabs: [
        { id: "id-1", kind: "notes", pageId: "p-1", title: "第一篇" },
        { id: "blank-2", kind: "blank" },
      ],
      activeTabId: "blank-2",
    };
    const afterSecond = openRightPanelFeature(withBlank, "notes", { forceNew: true }, nextId);
    expect(afterSecond).toEqual({
      tabs: [
        { id: "id-1", kind: "notes", pageId: "p-1", title: "第一篇" },
        { id: "id-2", kind: "notes", initialPageId: null, initialListOpen: true },
      ],
      activeTabId: "id-2",
    });

    // 右键某篇笔记「在新标签页打开」：即使同一篇已在某标签打开，也新建标签并指定 initialPageId / pageId。
    const afterOpenPage = openRightPanelFeature(
      afterSecond,
      "notes",
      { pageId: "p-1", forceNew: true },
      nextId,
    );
    expect(afterOpenPage.tabs).toHaveLength(3);
    expect(afterOpenPage.tabs[2]).toEqual({
      id: "id-3",
      kind: "notes",
      initialPageId: "p-1",
      pageId: "p-1",
    });
    expect(afterOpenPage.activeTabId).toBe("id-3");

    // 非 forceNew 时按 pageId 聚焦已有标签，不新建重复标签。
    const focusedExisting = openRightPanelFeature(
      {
        tabs: [
          { id: "id-1", kind: "notes", pageId: "p-1" },
          { id: "blank-3", kind: "blank" },
        ],
        activeTabId: "blank-3",
      },
      "notes",
      { pageId: "p-1" },
      nextId,
    );
    expect(focusedExisting).toEqual({
      tabs: [{ id: "id-1", kind: "notes", pageId: "p-1" }],
      activeTabId: "id-1",
    });
  });

  it("openRightPanelFeature 支持画布多开并避开已打开画布", () => {
    let seq = 0;
    const nextId = () => `c-${++seq}`;

    const first = openRightPanelFeature(
      { tabs: [{ id: "b1", kind: "blank" }], activeTabId: "b1" },
      "canvas",
      { forceNew: true },
      nextId,
    );
    expect(first).toEqual({
      tabs: [{ id: "c-1", kind: "canvas" }],
      activeTabId: "c-1",
    });

    const second = openRightPanelFeature(
      {
        tabs: [
          { id: "c-1", kind: "canvas", canvasId: "cv-1", title: "架构图" },
          { id: "b2", kind: "blank" },
        ],
        activeTabId: "b2",
      },
      "canvas",
      { forceNew: true },
      nextId,
    );
    expect(second).toEqual({
      tabs: [
        { id: "c-1", kind: "canvas", canvasId: "cv-1", title: "架构图" },
        {
          id: "c-2",
          kind: "canvas",
          initialListOpen: true,
          avoidCanvasIds: ["cv-1"],
        },
      ],
      activeTabId: "c-2",
    });
  });

  it("openRightPanelFeature 区分 forceNew 多开与外部跳转聚焦，并正确生成 Git / 文件标签名", () => {
    let seq = 0;
    const nextId = () => `t-${++seq}`;

    // 外部点击文件/终端/Git（无 forceNew）会聚焦已有标签并刷新 Git。
    const base: RightPanelState = {
      tabs: [
        { id: "term-1", kind: "terminal", project: "/repo/a" },
        { id: "files-1", kind: "files", project: "/repo/a" },
        { id: "git-1", kind: "git", refreshNonce: 1 },
        { id: "blank-1", kind: "blank" },
      ],
      activeTabId: "blank-1",
    };

    const focusFiles = openRightPanelFeature(base, "files", { project: "/repo/a" }, nextId);
    expect(focusFiles.activeTabId).toBe("files-1");
    expect(focusFiles.tabs).toHaveLength(3);

    const focusGit = openRightPanelFeature(base, "git", { initialView: "uncommitted" }, nextId);
    expect(focusGit.activeTabId).toBe("git-1");
    expect(focusGit.tabs.find((t) => t.id === "git-1")).toEqual({
      id: "git-1",
      kind: "git",
      refreshNonce: 2,
      initialView: "uncommitted",
    });

    // 用户从启动器点击（forceNew: true）一律在当前空白页新开同类型标签。
    const newTerm = openRightPanelFeature(
      base,
      "terminal",
      { project: "/repo/a", forceNew: true },
      nextId,
    );
    expect(newTerm.activeTabId).toBe("t-1");
    expect(newTerm.tabs.filter((t) => t.kind === "terminal")).toHaveLength(2);

    const newFiles = openRightPanelFeature(
      base,
      "files",
      { project: "/repo/a", forceNew: true },
      nextId,
    );
    expect(newFiles.activeTabId).toBe("t-2");
    const filesTabs = newFiles.tabs.filter(
      (t): t is Extract<(typeof newFiles.tabs)[number], { kind: "files" }> => t.kind === "files",
    );
    expect(filesTabs.map((t) => formatFilesTabLabel(newFiles.tabs, t))).toEqual(["a 1", "a 2"]);

    const diffProjectFiles = [
      { id: "f1", kind: "files" as const, project: "/repo/alpha" },
      { id: "f2", kind: "files" as const, project: "/repo/beta" },
    ];
    expect(diffProjectFiles.map((t) => formatFilesTabLabel(diffProjectFiles, t))).toEqual([
      "alpha",
      "beta",
    ]);

    const newGit = openRightPanelFeature(base, "git", { forceNew: true }, nextId);
    expect(newGit.activeTabId).toBe("t-3");
    expect(formatGitTabLabel(newGit.tabs, "git-1")).toBe("Git 1");
    expect(formatGitTabLabel(newGit.tabs, "t-3")).toBe("Git 2");

    // 浏览器在普通快捷打开（无 url 且无 forceNew）时优先聚焦已有浏览器标签；forceNew 时则开新标签。
    const browserBase: RightPanelState = {
      tabs: [
        { id: "br-1", kind: "browser", project: "/repo/a" },
        { id: "git-1", kind: "git", refreshNonce: 1 },
      ],
      activeTabId: "git-1",
    };
    const reusedBrowser = openRightPanelFeature(
      browserBase,
      "browser",
      { project: "/repo/a" },
      nextId,
    );
    expect(reusedBrowser.tabs).toHaveLength(2);
    expect(reusedBrowser.activeTabId).toBe("br-1");

    const newBrowser = openRightPanelFeature(
      browserBase,
      "browser",
      { project: "/repo/a", url: "http://localhost:3000", forceNew: true },
      nextId,
    );
    expect(newBrowser.tabs).toHaveLength(3);
    expect(newBrowser.activeTabId).toBe("t-4");
  });
});
