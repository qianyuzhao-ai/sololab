import type { v2 } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import {
  filterSlash,
  parseSlash,
  SLASH_COMMANDS,
  slashText,
  slashUnavailable,
} from "../src/lib/coding/slash-commands.ts";

const skill = (name: string, enabled = true) =>
  ({
    name,
    description: "",
    path: `/s/${name}/SKILL.md`,
    scope: "user",
    enabled,
  }) as v2.SkillMetadata;
const skills = [skill("coding-fix-bug"), skill("emil-ui-review"), skill("off", false)];
const names = (draft: string) => filterSlash(draft, skills).commands.map((c) => c.name);

describe("/ 命令", () => {
  it("只有开头是 /、而且只有一行时才算在敲命令", () => {
    expect(slashText("/rev")).toBe("rev");
    expect(slashText("请 /review")).toBeUndefined();
    expect(slashText("/review\n第二行")).toBeUndefined();
  });

  it("按最长的命令名匹配，后面是参数", () => {
    expect(parseSlash("/review")).toMatchObject({ command: { id: "review" }, argument: "" });
    expect(parseSlash("/review branch main")).toMatchObject({
      command: { id: "review-branch" },
      argument: "main",
    });
    expect(parseSlash("/rename  新的 名字 ")).toMatchObject({
      command: { id: "rename" },
      argument: "新的 名字",
    });
    expect(parseSlash("/reviewer")).toBeUndefined();
    expect(parseSlash("/nope")).toBeUndefined();
  });

  it("只敲 / 时列出全部命令和启用的 Skill", () => {
    const result = filterSlash("/", skills);
    expect(result.commands).toHaveLength(SLASH_COMMANDS.length);
    expect(result.skills.map((s) => s.name)).toEqual(["coding-fix-bug", "emil-ui-review"]);
  });

  it("按开头过滤，名字里包含的排后面；Skill 按包含过滤", () => {
    expect(names("/rev")).toEqual(["review", "review branch", "review commit"]);
    expect(filterSlash("/review", skills).skills.map((s) => s.name)).toEqual(["emil-ui-review"]);
    expect(names("/set")).toEqual(["usage reset"]);
  });

  it("敲了空格以后：补全更长的命令，或者只留正在写参数的那个命令，不再列 Skill", () => {
    expect(names("/review ")).toEqual(["review branch", "review commit", "review"]);
    expect(names("/review b")).toEqual(["review branch", "review"]);
    expect(names("/rename 新名字")).toEqual(["rename"]);
    expect(filterSlash("/rename 新名字", skills).skills).toEqual([]);
  });

  it("回复中、没项目时哪些命令不能用", () => {
    const review = SLASH_COMMANDS.find((c) => c.id === "review");
    const status = SLASH_COMMANDS.find((c) => c.id === "status");
    if (!review || !status) throw new Error("缺命令");
    const idle = { running: false, hasProject: true, hasThread: true };
    expect(slashUnavailable(review, { ...idle, running: true })).toBe("回复结束后可用");
    expect(slashUnavailable(review, { ...idle, hasProject: false })).toBe("需要先选项目");
    expect(slashUnavailable(status, { ...idle, running: true, hasProject: false })).toBeUndefined();
  });
  it("新聊天还没有会话：要会话的命令不可用，其他命令照常能用", () => {
    const draft = { running: false, hasProject: true, hasThread: false };
    const unavailable = SLASH_COMMANDS.filter((command) => slashUnavailable(command, draft)).map(
      (command) => command.id,
    );
    expect(unavailable).toEqual([
      "review",
      "review-branch",
      "review-commit",
      "compact",
      "fork",
      "rename",
      "archive",
      "goal",
    ]);
    const fork = SLASH_COMMANDS.find((command) => command.id === "fork");
    if (!fork) throw new Error("缺命令");
    expect(slashUnavailable(fork, draft)).toBe("发出第一条消息后可用");
  });
});
