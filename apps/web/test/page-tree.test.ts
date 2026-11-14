import type { PageTreeNode } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  canMovePage,
  dropPlacement,
  findTrail,
  flattenPages,
  pageTitle,
  parentIdOf,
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
