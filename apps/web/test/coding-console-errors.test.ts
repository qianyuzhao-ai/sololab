import type { ConsoleError } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  appendConsoleError,
  appendNetworkError,
  formatConsoleErrors,
  formatPageDiagnostics,
  MAX_CONSOLE_ERRORS,
} from "../src/lib/coding/console-errors.ts";

const error = (message: string, extra: Partial<ConsoleError> = {}): ConsoleError => ({
  message,
  pageUrl: "http://localhost:5173/",
  at: 0,
  ...extra,
});

describe("浏览器报错发给 Codex", () => {
  it("一条报错：页面、内容、位置", () => {
    expect(
      formatConsoleErrors([
        error("Uncaught TypeError: x is undefined", {
          source: "http://localhost:5173/src/App.tsx",
          line: 12,
        }),
      ]),
    ).toBe(
      [
        "内置浏览器里的页面报了一个错，帮我看看是什么原因：",
        "",
        "页面：http://localhost:5173/",
        "",
        "Uncaught TypeError: x is undefined",
        "位置：http://localhost:5173/src/App.tsx:12",
      ].join("\n"),
    );
  });

  it("多条报错编号，多行内容缩进对齐", () => {
    expect(formatConsoleErrors([error("第一个\n  at foo"), error("页面加载失败")])).toBe(
      [
        "内置浏览器里的页面报了 2 个错，帮我看看是什么原因：",
        "",
        "页面：http://localhost:5173/",
        "",
        "1. 第一个",
        "     at foo",
        "2. 页面加载失败",
      ].join("\n"),
    );
  });

  it("来自不同页面时，每条写自己的页面", () => {
    const text = formatConsoleErrors([
      error("a"),
      error("b", { pageUrl: "http://localhost:3000/" }),
    ]);
    expect(text).not.toContain("\n页面：http://localhost:5173/\n");
    expect(text).toContain("   页面：http://localhost:3000/");
  });

  it("没有报错就是空的", () => {
    expect(formatConsoleErrors([])).toBe("");
  });

  it("最多留最近的 100 条", () => {
    let errors: ConsoleError[] = [];
    for (let index = 0; index < MAX_CONSOLE_ERRORS + 5; index += 1) {
      errors = appendConsoleError(errors, error(String(index)));
    }
    expect(errors).toHaveLength(MAX_CONSOLE_ERRORS);
    expect(errors[0]?.message).toBe("5");
  });

  it("支持把接口 HTTP 4xx/5xx 与网络断连同控制台异常合并发给 AI", () => {
    const netError = {
      method: "POST",
      url: "http://localhost:3000/api/checkout",
      resourceType: "xhr",
      status: 500,
      durationMs: 42,
      pageUrl: "http://localhost:5173/",
      at: 10,
    };
    const netList = appendNetworkError([], netError);
    expect(netList).toEqual([netError]);
    const combined = formatPageDiagnostics([
      { kind: "console", error: error("Checkout failed") },
      { kind: "network", error: netError },
    ]);
    expect(combined).toContain("1. Checkout failed");
    expect(combined).toContain(
      "2. [网络请求 HTTP 500] POST http://localhost:3000/api/checkout (xhr, 42ms)",
    );
  });
});
