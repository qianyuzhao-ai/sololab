import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildIosColors, hexComponents, IOS_ASSETS_DIR } from "../scripts/build-ios-colors.ts";

describe("iOS 颜色资源", () => {
  it("iOS 工程里提交的颜色是最新的（改了 tokens 记得跑 pnpm build）", () => {
    for (const [relative, content] of buildIosColors()) {
      expect(readFileSync(new URL(relative, IOS_ASSETS_DIR), "utf8"), relative).toBe(content);
    }
  });

  it("Colors 文件夹里没有多余的旧颜色（token 删了，colorset 也要删）", () => {
    const expected = new Set(
      [...buildIosColors().keys()]
        .filter((k) => k.startsWith("Colors/") && k.endsWith(".colorset/Contents.json"))
        .map((k) => k.slice("Colors/".length, -"/Contents.json".length)),
    );
    const actual = readdirSync(new URL("Colors/", IOS_ASSETS_DIR)).filter((n) =>
      n.endsWith(".colorset"),
    );
    expect(actual.sort()).toEqual([...expected].sort());
  });

  it("只挑品牌色、状态色、agent 身份色和 diff 色", () => {
    const names = [...buildIosColors().keys()];
    expect(names).toContain("Colors/primary-foreground.colorset/Contents.json");
    // 品牌紫只放在 AccentColor，免得跟 SwiftUI 的 Color.primary 撞名
    expect(names).not.toContain("Colors/primary.colorset/Contents.json");
    expect(names).toContain("Colors/status-running.colorset/Contents.json");
    expect(names).toContain("Colors/agent-purple.colorset/Contents.json");
    expect(names).toContain("AccentColor.colorset/Contents.json");
    expect(names).not.toContain("Colors/background.colorset/Contents.json");
    expect(names).not.toContain("Colors/sidebar-primary.colorset/Contents.json");
  });

  it("十六进制颜色转成 Xcode 的分量", () => {
    expect(hexComponents("#6b3ad6")).toEqual({
      alpha: "1.000",
      blue: "0xD6",
      green: "0x3A",
      red: "0x6B",
    });
    expect(hexComponents("#ffffff80").alpha).toBe("0.502");
    expect(() => hexComponents("red")).toThrow();
  });
});
