import { describe, expect, it } from "vitest";
import { formatDuration, formatValue, toolLabel, toolSummary } from "../src/lib/tool-labels.ts";

describe("工具的显示", () => {
  it("认识的工具用中文名，不认识的显示原名", () => {
    expect(toolLabel("current_time")).toBe("查时间");
    expect(toolLabel("mcp_sololab_memory_remember")).toBe("保存记忆");
    expect(toolLabel("mcp__sololab_memory__recall")).toBe("查找记忆");
    expect(toolLabel("sololab_memory/forget")).toBe("删除记忆");
    expect(toolLabel("mcp_sololab_notes_notes_read")).toBe("读取笔记");
    expect(toolLabel("mcp_sololab_notes_notes_edit_blocks")).toBe("批量修改笔记");
    expect(toolLabel("canvas_read")).toBe("读取画布");
    expect(toolLabel("mcp__sololab_canvas__canvas_add_elements")).toBe("追加画布元素");
    expect(toolLabel("browser_open")).toBe("打开网页");
    expect(toolLabel("mcp__sololab_browser__browser_snapshot")).toBe("读取页面快照");
    expect(toolLabel("mcp__sololab_browser__browser_hover")).toBe("悬停页面元素");
    expect(toolLabel("mcp__sololab_browser__browser_resize")).toBe("切换视口与网页主题");
    expect(toolLabel("mcp__sololab_browser__browser_network")).toBe("读取网络请求");
    expect(toolLabel("sololab_browser/browser_evaluate")).toBe("执行页面脚本");
    expect(toolLabel("update_steps")).toBe("更新执行计划");
    expect(toolLabel("update_plan")).toBe("更新执行计划");
    expect(toolLabel("TodoWrite")).toBe("更新任务清单");
    expect(toolLabel("github_search")).toBe("github_search");
  });

  it("摘要：字符串和数字连起来，空的、对象不算，太长截断", () => {
    expect(toolSummary({ timeZone: "Asia/Shanghai" })).toBe("Asia/Shanghai");
    expect(toolSummary({ a: "x", b: 2, c: { d: 1 }, e: " " })).toBe("x、2");
    expect(toolSummary({})).toBe("");
    expect(toolSummary(null)).toBe("");
    expect(toolSummary({ q: "字".repeat(60) })).toHaveLength(40);
  });

  it("耗时：10 秒以内一位小数", () => {
    expect(formatDuration(12)).toBe("<0.1s");
    expect(formatDuration(840)).toBe("0.8s");
    expect(formatDuration(15_400)).toBe("15s");
    expect(formatDuration(59_999)).toBe("59s");
    expect(formatDuration(60_000)).toBe("1分0秒");
    expect(formatDuration(984_000)).toBe("16分24秒");
  });

  it("值：字符串原样，其他缩进 JSON", () => {
    expect(formatValue("hi")).toBe("hi");
    expect(formatValue({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(formatValue(undefined)).toBe("null");
  });
});
