import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTokensCss, checkColorModes, diffColorModes } from "../scripts/build-tokens.ts";

const read = (name: string) =>
  readFileSync(new URL(`../generated/${name}`, import.meta.url), "utf8");

describe("生成的 CSS", () => {
  it("仓库里提交的文件是最新的（改了 tokens 记得跑 pnpm build）", async () => {
    const { tokensCss, tailwindCss } = await buildTokensCss();
    expect(read("tokens.css")).toBe(tokensCss);
    expect(read("tailwind-theme.css")).toBe(tailwindCss);
  });

  it("深色同时有跟随系统和手动切换两份", async () => {
    const { tokensCss } = await buildTokensCss();
    expect(tokensCss).toContain("@media (prefers-color-scheme: dark)");
    expect(tokensCss).toContain(':root:not([data-theme="light"])');
    expect(tokensCss).toContain(':root[data-theme="dark"]');
  });

  it("Tailwind 自带的颜色被清空，只能用 token", async () => {
    const { tailwindCss } = await buildTokensCss();
    expect(tailwindCss).toContain("--color-*: initial;");
    expect(tailwindCss).toContain("--color-primary: var(--sl-color-primary);");
  });

  it("字号自动带上对应的行高", async () => {
    const { tailwindCss } = await buildTokensCss();
    expect(tailwindCss).toContain("--text-base: var(--sl-text-base);");
    expect(tailwindCss).toContain("--text-base--line-height: var(--sl-leading-base);");
  });

  it("给 shadcn/ui 的原始变量名起了别名", async () => {
    const { tokensCss } = await buildTokensCss();
    expect(tokensCss).toContain("--primary: var(--sl-color-primary);");
    expect(tokensCss).toContain("--radius: var(--sl-radius-lg);");
  });

  it("间距基数接到 4pt 网格", async () => {
    const { tokensCss, tailwindCss } = await buildTokensCss();
    expect(tokensCss).toContain("--sl-space-unit: 4px;");
    expect(tailwindCss).toContain("--spacing: var(--sl-space-unit);");
  });
});

describe("深浅色对照", () => {
  it("现在的 token 深浅色是对得上的", () => {
    expect(() => checkColorModes()).not.toThrow();
  });

  it("能找出只在一边出现的颜色", () => {
    expect(diffColorModes(["bg", "fg", "new"], ["bg", "fg", "old"])).toEqual({
      onlyLight: ["new"],
      onlyDark: ["old"],
    });
  });
});
