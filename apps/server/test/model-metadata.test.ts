import { describe, expect, it } from "vitest";
import { readModelMetadata } from "../src/providers/model-metadata.ts";
import { officialModel } from "../src/providers/official-models.ts";

describe("模型元数据", () => {
  it("提取厂商提供的上下文、模态与推理参数", () => {
    const m = readModelMetadata(
      {
        id: "deepseek-flash",
        name: "Flash",
        context_window: 1048576,
        max_output_tokens: 393216,
        input_modalities: ["text", "image"],
        effort: { supported_levels: ["low", "high", "max"], default_level: "high" },
        api_key: "secret",
      },
      "https://api.deepseek.com/models",
      100,
    );
    expect(m).toMatchObject({
      contextWindow: 1048576,
      maxOutputTokens: 393216,
      vision: true,
      reasoning: true,
      defaultEffort: "high",
      source: "provider",
      checkedAt: 100,
    });
    expect(m).not.toHaveProperty("api_key");
  });
  it("缺少元数据时保持未知，不根据模型名称猜能力", () => {
    expect(readModelMetadata({ id: "custom-vision" }, "https://relay.test/models", 100)).toBeNull();
  });
  it("忽略非法字段，保留其他有效元数据", () => {
    expect(
      readModelMetadata(
        { id: "m", context_window: -2, max_output_tokens: 42 },
        "https://relay.test/models",
        100,
      ),
    ).toMatchObject({ maxOutputTokens: 42 });
  });
  it("官方基线只匹配明确的模型和兼容别名", () => {
    expect(officialModel("deepseek-flash")).toMatchObject({ vision: true, source: "official" });
    expect(officialModel("deepseek-v4-pro")).toMatchObject({ vision: false });
    expect(officialModel("unknown")).toBeNull();
  });
});
