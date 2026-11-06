import { describe, expect, it } from "vitest";
import { detailLine, errorText, kindLabel, statusLine } from "../src/lib/provider-labels.ts";

describe("Provider 显示", () => {
  it("厂商名", () => {
    expect(kindLabel("anthropic")).toBe("Claude");
    expect(kindLabel("openai_compatible")).toBe("自定义配置");
  });

  it("第二行：官方接口或中转站域名，加 Key 提示", () => {
    expect(detailLine({ baseUrl: null, keyHint: "sk-…abcd" })).toBe("官方接口 · sk-…abcd");
    expect(detailLine({ baseUrl: "https://api.example-relay.com/v1", keyHint: "…9f2a" })).toBe(
      "api.example-relay.com · …9f2a",
    );
  });

  it("第三行：状态", () => {
    expect(statusLine({ status: "ok", lastError: null, models: ["a", "b"] })).toEqual({
      tone: "done",
      text: "正常 · 2 个模型",
    });
    expect(statusLine({ status: "failed", lastError: "unauthorized", models: [] })).toEqual({
      tone: "failed",
      text: `连接失败 · ${errorText("unauthorized")}`,
    });
    expect(statusLine({ status: "unknown", lastError: null, models: [] }).tone).toBe("neutral");
  });
});
