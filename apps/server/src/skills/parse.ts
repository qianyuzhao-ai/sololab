import { MAX_SKILL_BODY_BYTES, MAX_SKILL_DOCUMENT_BYTES, SkillName } from "@sololab/protocol";
import { isMap, parseDocument } from "yaml";

const encoder = new TextEncoder();
export const SKILL_SCRIPT_NOTICE =
  "这份 Skill 引用了脚本。脚本暂不支持执行，请按正文说明完成可做的步骤。";

export function parseSkill(source: string) {
  if (encoder.encode(source).length > MAX_SKILL_DOCUMENT_BYTES) {
    throw new Error("Skill 文件过大，正文最多 64 KB");
  }
  const markdown = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!/^---[ \t]*\n/.test(markdown)) throw new Error("开头需要用 --- 包住 YAML 信息");
  const start = markdown.indexOf("\n") + 1;
  const rest = markdown.slice(start);
  const end = /^---[ \t]*$/m.exec(rest);
  if (!end) throw new Error("YAML 信息缺少结束的 ---");
  const header = parseDocument(rest.slice(0, end.index));
  if (header.errors.length || !isMap(header.contents)) throw new Error("YAML 信息格式不正确");
  const name = SkillName.safeParse(header.get("name"));
  if (!name.success) throw new Error("name 只能用小写字母、数字和横线，最多 64 字符");
  const description = header.get("description");
  if (typeof description !== "string" || !description.trim() || description.trim().length > 1024) {
    throw new Error("description 需要填写文字，最多 1024 字符");
  }
  const body = rest.slice(end.index + end[0].length + 1);
  if (!body.trim()) throw new Error("请填写 Skill 正文");
  if (encoder.encode(body).length > MAX_SKILL_BODY_BYTES) throw new Error("Skill 正文最多 64 KB");
  const content = body.replace(/^(?:[ \t]*\n)+/, "").trimEnd();
  return {
    name: name.data,
    description: description.trim(),
    content,
    markdown,
    hasScripts: /\bscripts\//i.test(content),
  };
}
