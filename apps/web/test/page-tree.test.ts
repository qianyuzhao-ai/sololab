import type { PageTreeNode } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  buildLibraryRows,
  canMovePage,
  collectParentIds,
  countPages,
  dropPlacement,
  findTrail,
  flattenPages,
  pageTitle,
  parentIdOf,
  splitHighlightParts,
} from "../src/pages/notes/page-tree.ts";

const page = (id: string, children: PageTreeNode[] = []): PageTreeNode => ({
  id,
  title: id,
  children,
});

// 甲
//   甲1
//     甲1a
//   甲2
// 乙
const tree = [page("甲", [page("甲1", [page("甲1a")]), page("甲2")]), page("乙")];

describe("页面树", () => {
  it("空标题显示成未命名", () => {
    expect(pageTitle("  ")).toBe("未命名");
    expect(pageTitle("周会")).toBe("周会");
  });

  it("能找到一页的上级页面", () => {
    expect(findTrail(tree, "甲1a")?.map((node) => node.id)).toEqual(["甲", "甲1", "甲1a"]);
    expect(findTrail(tree, "没有")).toBeUndefined();
    expect(parentIdOf(tree, "甲1a")).toBe("甲1");
    expect(parentIdOf(tree, "乙")).toBeNull();
    expect(parentIdOf(tree, "没有")).toBeUndefined();
  });

  it("摊平以后按显示的顺序，带着层级", () => {
    expect(flattenPages(tree).map((item) => `${item.depth}:${item.id}`)).toEqual([
      "0:甲",
      "1:甲1",
      "2:甲1a",
      "1:甲2",
      "0:乙",
    ]);
  });

  it("不能挪进自己或者自己下面，别的都行", () => {
    expect(canMovePage(tree, "甲", null)).toBe(true);
    expect(canMovePage(tree, "甲", "乙")).toBe(true);
    expect(canMovePage(tree, "甲", "甲")).toBe(false);
    expect(canMovePage(tree, "甲", "甲1a")).toBe(false);
    expect(canMovePage(tree, "甲1a", "甲")).toBe(true);
  });

  describe("拖到一行上落在哪", () => {
    it("拖到中间是放进它里面，排最后", () => {
      expect(dropPlacement(tree, "乙", "甲", "inside")).toEqual({ parentId: "甲" });
      expect(dropPlacement(tree, "甲", "甲1", "inside")).toBeUndefined();
      expect(dropPlacement(tree, "甲", "甲", "inside")).toBeUndefined();
    });

    it("拖到上、下边缘是排到它前面、后面，跟它同一层", () => {
      expect(dropPlacement(tree, "乙", "甲2", "before")).toEqual({ parentId: "甲", index: 1 });
      expect(dropPlacement(tree, "乙", "甲2", "after")).toEqual({ parentId: "甲", index: 2 });
      expect(dropPlacement(tree, "甲1a", "乙", "after")).toEqual({ parentId: null, index: 2 });
    });

    it("同一层里换位置：位置是把拖着的那一页拿掉以后算的", () => {
      // 甲1 拖到甲2 后面：拿掉甲1 以后只剩 [甲2]，排在第 1 个。
      expect(dropPlacement(tree, "甲1", "甲2", "after")).toEqual({ parentId: "甲", index: 1 });
      // 甲2 拖到甲1 前面：排在第 0 个。
      expect(dropPlacement(tree, "甲2", "甲1", "before")).toEqual({ parentId: "甲", index: 0 });
    });

    it("不能排到自己下面的页面旁边", () => {
      expect(dropPlacement(tree, "甲", "甲1a", "before")).toBeUndefined();
    });
  });
});

describe("废纸篓还剩几天", () => {
  const now = Date.parse("2026-11-15T12:00:00Z");
  it("刚删的还剩 30 天，快到期的不到一天算 1 天，过期的是 0", async () => {
    const { daysLeft } = await import("../src/pages/notes/notes-trash.tsx");
    expect(daysLeft("2026-11-15T12:00:00Z", now)).toBe(30);
    expect(daysLeft("2026-11-05T12:00:00Z", now)).toBe(20);
    expect(daysLeft("2026-10-16T18:00:00Z", now)).toBe(1);
    expect(daysLeft("2026-10-01T00:00:00Z", now)).toBe(0);
  });
});

describe("页面库辅助函数", () => {
  it("统计全部页面数与带子页面的父节点 id", () => {
    expect(countPages(tree)).toBe(5);
    expect(countPages([])).toBe(0);
    expect(collectParentIds(tree)).toEqual(["甲", "甲1"]);
  });

  it("默认展开全部分支并正确计算层级引导线", () => {
    const rows = buildLibraryRows(tree);
    expect(
      rows.map((row) => ({
        id: row.id,
        depth: row.depth,
        trail: row.trail,
        hasChildren: row.hasChildren,
        descendantCount: row.descendantCount,
        showingChildren: row.showingChildren,
        isLast: row.isLast,
        ancestorGuides: row.ancestorGuides,
        matched: row.matched,
      })),
    ).toEqual([
      {
        id: "甲",
        depth: 0,
        trail: "",
        hasChildren: true,
        descendantCount: 3,
        showingChildren: true,
        isLast: false,
        ancestorGuides: [],
        matched: true,
      },
      {
        id: "甲1",
        depth: 1,
        trail: "甲",
        hasChildren: true,
        descendantCount: 1,
        showingChildren: true,
        isLast: false,
        ancestorGuides: [],
        matched: true,
      },
      {
        id: "甲1a",
        depth: 2,
        trail: "甲 / 甲1",
        hasChildren: false,
        descendantCount: 0,
        showingChildren: false,
        isLast: true,
        ancestorGuides: [true],
        matched: true,
      },
      {
        id: "甲2",
        depth: 1,
        trail: "甲",
        hasChildren: false,
        descendantCount: 0,
        showingChildren: false,
        isLast: true,
        ancestorGuides: [],
        matched: true,
      },
      {
        id: "乙",
        depth: 0,
        trail: "",
        hasChildren: false,
        descendantCount: 0,
        showingChildren: false,
        isLast: true,
        ancestorGuides: [],
        matched: true,
      },
    ]);
  });

  it("支持收起单个父页面，同时保留原树子页面计数", () => {
    const rows = buildLibraryRows(tree, { collapsed: new Set(["甲1"]) });
    expect(rows.map((row) => `${row.id}:${row.showingChildren}:${row.descendantCount}`)).toEqual([
      "甲:true:3",
      "甲1:false:1",
      "甲2:false:0",
      "乙:false:0",
    ]);
  });

  it("筛选时自动展开命中分支：搜子页面保留祖先路径，搜父页面保留所有后代", () => {
    const byChild = buildLibraryRows(tree, {
      collapsed: new Set(["甲", "甲1"]),
      query: "甲1a",
    });
    expect(
      byChild.map((row) => ({
        id: row.id,
        matched: row.matched,
        isLast: row.isLast,
        showingChildren: row.showingChildren,
        ancestorGuides: row.ancestorGuides,
      })),
    ).toEqual([
      { id: "甲", matched: false, isLast: true, showingChildren: true, ancestorGuides: [] },
      { id: "甲1", matched: false, isLast: true, showingChildren: true, ancestorGuides: [] },
      { id: "甲1a", matched: true, isLast: true, showingChildren: false, ancestorGuides: [false] },
    ]);

    const byParent = buildLibraryRows(tree, { query: "甲" });
    expect(byParent.map((row) => `${row.id}:${row.matched}`)).toEqual([
      "甲:true",
      "甲1:true",
      "甲1a:true",
      "甲2:true",
    ]);
  });

  it("高亮分段在开头命中时也能准确标记", () => {
    expect(splitHighlightParts("Design 功能", ["design"])).toEqual([
      { key: 0, text: "Design", matched: true },
      { key: 6, text: " 功能", matched: false },
    ]);
  });
});
