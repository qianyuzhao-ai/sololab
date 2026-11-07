import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { McpStore } from "../src/mcp/store.ts";
import type { Sql } from "../src/providers/store.ts";
import { parseSkill } from "../src/skills/parse.ts";
import { SkillStore } from "../src/skills/store.ts";
import { loadSkillTool, skillPrompt } from "../src/skills/tools.ts";

function setup() {
  const db = new DatabaseSync(":memory:");
  const sql = ((parts: TemplateStringsArray, ...values: unknown[]) =>
    db.prepare(parts.join("?")).all(...(values as never[]))) as Sql;
  const store = new SkillStore(sql);
  const draft = parseSkill(
    "---\nname: weekly-report\ndescription: 周报整理\n---\n\n专用说明，参考 scripts/report.py。",
  );
  const saved = store.save(draft);
  if (!saved || "inputError" in saved) throw new Error("测试 Skill 保存失败");
  return { store, saved, draft, sql };
}

it("目录只暴露已启用且已授权的元数据，工具每次读取都会重新校验", async () => {
  const { store, saved } = setup();
  const tool = loadSkillTool(async (name) => store.load("agent-a", name));
  const load = async () =>
    tool.execute({ name: saved.name }, { toolCallId: "t", messages: [], context: {} });
  expect(store.catalog("agent-a")).toEqual([]);
  await expect(load()).rejects.toThrow("未授权");
  store.setGrants("agent-a", [saved.id]);
  expect(store.catalog("agent-b")).toEqual([]);
  expect(skillPrompt(store.catalog("agent-a"))).toContain("周报整理");
  expect(skillPrompt(store.catalog("agent-a"))).not.toContain("专用说明");
  expect(await load()).toMatch(/^这份 Skill 引用了脚本。.*\n\n专用说明/);
  expect(store.list()[0]?.agentCount).toBe(1);
  store.toggle(saved.id, false);
  expect(store.catalog("agent-a")).toEqual([]);
  await expect(load()).rejects.toThrow("未启用");
  store.toggle(saved.id, true);
  store.setGrants("agent-a", []);
  await expect(load()).rejects.toThrow("未授权");
});

it("删 agent 清理 Skill 授权，删 Skill 清理所有关联", () => {
  const { store, saved, sql } = setup();
  const mcp = new McpStore(sql, async () => {
    throw new Error("无需凭证");
  });
  store.setGrants("agent-a", [saved.id]);
  store.setGrants("agent-b", [saved.id]);
  mcp.removeAgent("agent-a");
  expect(store.idsFor("agent-a")).toEqual([]);
  expect(store.idsFor("agent-b")).toEqual([saved.id]);
  expect(store.remove(saved.id)).toBe(true);
  expect(store.idsFor("agent-b")).toEqual([]);
  expect(store.get(saved.id)).toBeNull();
});

it("拒绝重复名称，编辑保留 ID 和已有权限", () => {
  const { store, draft, saved } = setup();
  store.setGrants("agent-a", [saved.id]);
  expect(store.save(draft)).toEqual({ inputError: "这个 Skill 名称已被使用" });
  const edited = parseSkill(draft.markdown.replace("weekly-report", "monthly-report"));
  expect(store.save(edited, saved.id)).toMatchObject({
    id: saved.id,
    name: "monthly-report",
    agentCount: 1,
  });
  expect(store.load("agent-a", "weekly-report")).toBeNull();
  expect(store.load("agent-a", "monthly-report")).toContain("专用说明");
});
