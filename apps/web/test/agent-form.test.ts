import type { AgentDetail, ProviderView } from "@sololab/protocol";
import { describe, expect, it } from "vitest";
import {
  formFromDetail,
  formToRequest,
  modelOptions,
  NEW_AGENT_FORM,
  toggleMcpId,
} from "../src/lib/agent-form.ts";

const detail: AgentDetail = {
  id: "a1",
  name: "研究员",
  color: "blue",
  isPrimary: false,
  pinnedAt: null,
  createdAt: 0,
  persona: "严谨",
  model: { providerId: "p1", model: "deepseek-chat" },
  profileOverride: null,
  mcpIds: ["m1"],
};

const provider = (over: Partial<ProviderView>): ProviderView => ({
  id: "p1",
  kind: "deepseek",
  name: "DeepSeek",
  baseUrl: null,
  keyHint: "sk-…abcd",
  models: ["deepseek-chat"],
  defaultModel: "deepseek-chat",
  isDefault: true,
  status: "ok",
  lastError: null,
  createdAt: 0,
  ...over,
});

describe("agent 表单", () => {
  it("详情 → 表单 → 请求，来回不丢东西", () => {
    const form = formFromDetail(detail);
    expect(form.overrideOn).toBe(false);
    expect(formToRequest(form)).toEqual({
      name: "研究员",
      color: "blue",
      persona: "严谨",
      model: { providerId: "p1", model: "deepseek-chat" },
      profileOverride: null,
      mcpIds: ["m1"],
      skillIds: [],
      localMcpIds: [],
    });
  });

  it("MCP 勾选：新建默认一个都不给；勾上、取消、重复勾都对", () => {
    expect(NEW_AGENT_FORM.mcpIds).toEqual([]);
    let ids = toggleMcpId([], "a", true);
    ids = toggleMcpId(ids, "a", true);
    ids = toggleMcpId(ids, "b", true);
    expect(ids).toEqual(["a", "b"]);
    expect(toggleMcpId(ids, "a", false)).toEqual(["b"]);
  });

  it("打开单独画像：整份带上（去掉首尾空格）；关掉就是 null", () => {
    const form = {
      ...formFromDetail(detail),
      overrideOn: true,
      override: { name: " QY ", background: "", preferences: "给出处" },
    };
    expect(formToRequest(form)?.profileOverride).toEqual({
      name: "QY",
      background: "",
      preferences: "给出处",
    });
    expect(formToRequest({ ...form, overrideOn: false })?.profileOverride).toBeNull();
  });

  it("没名字或没选模型不能保存", () => {
    expect(formToRequest(NEW_AGENT_FORM)).toBeNull();
    expect(formToRequest({ ...formFromDetail(detail), name: "  " })).toBeNull();
  });

  it("当前模型不在可选里时也列出来，标明原因", () => {
    const options = modelOptions([provider({ status: "failed" })], "p1::deepseek-chat");
    expect(options[0]).toEqual({
      value: "p1::deepseek-chat",
      label: "deepseek-chat（DeepSeek，当前不可用）",
    });
    expect(modelOptions([], "gone::m")[0]?.label).toBe("m（Provider 已删除）");
    expect(modelOptions([provider({})], "p1::deepseek-chat")).toHaveLength(1);
  });
});
