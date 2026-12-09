import { describe, expect, it } from "vitest";
import { resolveNoteExternalLinkAction } from "./note-editor.tsx";

describe("resolveNoteExternalLinkAction", () => {
  it("开启内置浏览器偏好且具备内置打开入口时，http(s) 链接只走内置浏览器", () => {
    expect(
      resolveNoteExternalLinkAction("https://example.com/docs", {
        preferBuiltinBrowser: true,
        hasBuiltinHandler: true,
      }),
    ).toEqual({ action: "builtin", url: "https://example.com/docs" });
  });

  it("关闭内置浏览器偏好时，网页链接走系统默认浏览器", () => {
    expect(
      resolveNoteExternalLinkAction("https://example.com/docs", {
        preferBuiltinBrowser: false,
        hasBuiltinHandler: true,
      }),
    ).toEqual({ action: "external", url: "https://example.com/docs" });
  });

  it("按住修饰键（如 ⌘/Ctrl）点击时，强制走系统默认浏览器", () => {
    expect(
      resolveNoteExternalLinkAction("https://example.com/docs", {
        preferBuiltinBrowser: true,
        hasBuiltinHandler: true,
        hasModifiers: true,
      }),
    ).toEqual({ action: "external", url: "https://example.com/docs" });
  });

  it("独立笔记页无内置浏览器回调时，走系统默认浏览器", () => {
    expect(
      resolveNoteExternalLinkAction("https://example.com/docs", {
        preferBuiltinBrowser: true,
        hasBuiltinHandler: false,
      }),
    ).toEqual({ action: "external", url: "https://example.com/docs" });
  });

  it("非 http(s) 协议链接（如 mailto）始终交由系统处理，空白链接忽略", () => {
    expect(
      resolveNoteExternalLinkAction("mailto:hi@example.com", {
        preferBuiltinBrowser: true,
        hasBuiltinHandler: true,
      }),
    ).toEqual({ action: "external", url: "mailto:hi@example.com" });
    expect(
      resolveNoteExternalLinkAction("   ", {
        preferBuiltinBrowser: true,
        hasBuiltinHandler: true,
      }),
    ).toBeNull();
  });
});
