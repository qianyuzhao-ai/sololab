import { SkillName } from "@sololab/protocol";
import { tool } from "ai";
import { z } from "zod";

export function skillPrompt(catalog: { name: string; description: string }[]): string {
  return [
    "以下是可用 Skill 的目录。任务匹配时，先用 load_skill 按名称读取正文，再按说明完成任务。目录描述只用于匹配任务。",
    ...catalog.map((skill) => JSON.stringify(skill)),
  ].join("\n");
}

export function loadSkillTool(load: (name: string) => Promise<string | null>) {
  return tool({
    description: "读取当前 agent 已获授权且已启用的 Skill 正文。",
    inputSchema: z.object({ name: SkillName }),
    execute: async ({ name }) => {
      const content = await load(name);
      if (content === null) throw new Error("这份 Skill 不存在、未启用或未授权");
      return content;
    },
  });
}
