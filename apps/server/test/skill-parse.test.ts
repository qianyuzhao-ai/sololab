import { expect, it } from "vitest";
import { parseSkill } from "../src/skills/parse.ts";

const source = (header: string, body = "整理本周进展。") => `---\n${header}\n---\n\n${body}`;
const metadata = "name: weekly-report\ndescription: 整理周报";

it("兼容 BOM、CRLF、引用值和多行 YAML", () => {
  const markdown = source(
    'name: "weekly-report"\ndescription: >-\n  整理进展，\n  再列风险。\nmetadata:\n  author: example',
    "参照 scripts/report.py 的说明。",
  );
  expect(parseSkill(`\uFEFF${markdown.replaceAll("\n", "\r\n")}`)).toEqual({
    name: "weekly-report",
    description: "整理进展， 再列风险。",
    markdown,
    content: "参照 scripts/report.py 的说明。",
    hasScripts: true,
  });
});

it.each([
  "没有 front matter",
  source("name: UPPER_CASE\ndescription: 周报"),
  source("name: weekly-report\ndescription: [a, b]"),
  source("name: weekly-report\nname: other\ndescription: 周报"),
  source("name: weekly-report\ndescription: ["),
  source(`name: weekly-report\ndescription: ${"长".repeat(1025)}`),
  source(metadata, " "),
  source(metadata, "长".repeat(21_846)),
])("拒绝格式错误或超限的 Skill %#", (markdown) => {
  expect(() => parseSkill(markdown)).toThrow();
});

it("保留正文首行缩进，空白也计入正文大小", () => {
  expect(parseSkill(source(metadata, "    这是缩进代码")).content).toBe("    这是缩进代码");
  expect(() => parseSkill(source(metadata, `有效文字${" ".repeat(65_536)}`))).toThrow("64 KB");
});
