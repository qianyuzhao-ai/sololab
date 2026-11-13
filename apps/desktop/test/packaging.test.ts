import { describe, expect, it, vi } from "vitest";

// renderer-protocol.ts 引用了 electron；这里只测不碰 electron 的两个函数。
vi.mock("electron", () => ({}));
const { isAppProtocolUrl, resolveAppPath } = await import("../src/main/renderer-protocol.ts");
const { mergePath, parseShellPath } = await import("../src/main/shell-path.ts");

describe("app://sololab/ 协议", () => {
  const root = "/Applications/SoloLab.app/Contents/Resources/renderer";

  it("把地址换成界面目录里的文件", () => {
    expect(resolveAppPath(root, "app://sololab/")).toBe(`${root}/`);
    expect(resolveAppPath(root, "app://sololab/assets/index-abc.js")).toBe(
      `${root}/assets/index-abc.js`,
    );
    expect(resolveAppPath(root, "app://sololab/settings/general")).toBe(`${root}/settings/general`);
    expect(resolveAppPath(root, "app://sololab/%E4%B8%AD%E6%96%87.png")).toBe(`${root}/中文.png`);
  });

  it("想跳出界面目录的一律拒绝", () => {
    // URL 本身会把 .. 和 %2e%2e 先消掉，落回目录里面，不算逃出去。
    expect(resolveAppPath(root, "app://sololab/../../../../etc/passwd")).toBe(`${root}/etc/passwd`);
    expect(resolveAppPath(root, "app://sololab/%2e%2e/%2e%2e/secret")).toBe(`${root}/secret`);
    // 编码过的斜杠 URL 不管，解码以后才变成 ../..，这种要靠我们拦。
    expect(resolveAppPath(root, "app://sololab/assets/%2e%2e%2f%2e%2e%2fsecret")).toBeUndefined();
    expect(resolveAppPath(root, "app://sololab/%E0%A4%A")).toBeUndefined();
  });

  it("只认 app://sololab", () => {
    expect(isAppProtocolUrl("app://sololab/settings")).toBe(true);
    expect(isAppProtocolUrl("app://other/")).toBe(false);
    expect(isAppProtocolUrl("http://localhost:5173/")).toBe(false);
    expect(isAppProtocolUrl("不是网址")).toBe(false);
  });
});

describe("登录 shell 的 PATH", () => {
  it("从带杂音的输出里取出 PATH", () => {
    expect(
      parseShellPath("欢迎回来！\n__SOLOLAB_PATH__/opt/homebrew/bin:/usr/bin__SOLOLAB_PATH__"),
    ).toBe("/opt/homebrew/bin:/usr/bin");
    expect(parseShellPath("没有标记")).toBeUndefined();
    expect(parseShellPath("__SOLOLAB_PATH____SOLOLAB_PATH__")).toBeUndefined();
  });

  it("登录 shell 的在前，原来的在后，去重", () => {
    expect(mergePath("/opt/homebrew/bin:/usr/bin", "/usr/bin:/bin")).toBe(
      "/opt/homebrew/bin:/usr/bin:/bin",
    );
    expect(mergePath("/a", undefined)).toBe("/a");
  });
});
