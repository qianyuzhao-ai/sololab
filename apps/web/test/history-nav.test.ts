import { describe, expect, it } from "vitest";
import { nextFurthest } from "../src/lib/history-nav.ts";

describe("前进按钮：记下走到过的最远一条", () => {
  it("后退不改最远的，所以还能前进", () => {
    expect(nextFurthest(3, 2, "BACK")).toBe(3);
  });

  it("前进、跳转、替换当前页面也不改", () => {
    expect(nextFurthest(3, 3, "FORWARD")).toBe(3);
    expect(nextFurthest(3, 1, "GO")).toBe(3);
    expect(nextFurthest(3, 1, "REPLACE")).toBe(3);
  });

  it("后退以后打开新页面，前面的记录被截掉，最远的就是当前这条", () => {
    expect(nextFurthest(3, 2, "PUSH")).toBe(2);
  });

  it("一直往前打开新页面，最远的跟着往前", () => {
    expect(nextFurthest(3, 4, "PUSH")).toBe(4);
  });
});
