import type { AvailableCommand, SkillEntry } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  agentSlashText,
  filterAgentSlash,
  formatAgentCommandDescription,
  LOCAL_SLASH_COMMANDS,
  localSlashUnavailable,
  parseLocalSlash,
} from "../src/lib/coding/agent-slash.ts";

const agentCommands: AvailableCommand[] = [
  { name: "new", description: "重名命令应该去重" },
  { name: "swarm", description: "Run a swarm of agents" },
  { name: "compact", description: "压缩上下文" },
  { name: "review", description: "代码审查", input: { hint: "分支或提交" } },
  { name: "vercel-cli", description: "Vercel CLI skill" },
  { name: "ai-sdk", description: "Vercel AI SDK skill" },
];

describe("ACP 斜杠命令", () => {
  it("只识别单行以 / 开头的输入", () => {
    expect(agentSlashText("/diff")).toBe("diff");
    expect(agentSlashText("hello")).toBeUndefined();
    expect(agentSlashText("/diff\nsecond")).toBeUndefined();
  });

  it("三层拆分核心命令、工作台命令与 Skills：空输入折叠 Skills，输入关键词后匹配 Skills", () => {
    const all = filterAgentSlash("/", agentCommands);
    expect(all.core.map((c) => c.name)).toEqual(["swarm", "compact", "review"]);
    expect(all.local.length).toBe(LOCAL_SLASH_COMMANDS.length);
    expect(all.skills).toEqual([]);
    expect(all.hiddenSkillCount).toBe(2);

    const bySkill = filterAgentSlash("/ver", agentCommands);
    expect(bySkill.core).toEqual([]);
    expect(bySkill.local).toEqual([]);
    expect(bySkill.skills.map((c) => c.name)).toEqual(["vercel-cli", "ai-sdk"]);
    expect(bySkill.hiddenSkillCount).toBe(0);

    const byCore = filterAgentSlash("/sw", agentCommands);
    expect(byCore.core.map((c) => c.name)).toEqual(["swarm"]);
    expect(byCore.skills).toEqual([]);
  });

  it("不支持分叉时直接隐藏 /fork，核心命令返回简短中文注释", () => {
    const withoutFork = filterAgentSlash("/", agentCommands, { canFork: false });
    expect(withoutFork.local.some((c) => c.id === "fork")).toBe(false);
    expect(formatAgentCommandDescription({ name: "swarm", description: "long english" })).toBe(
      "启动蜂群多 Agent 并行协作",
    );
    expect(formatAgentCommandDescription({ name: "ai-sdk", description: "AI SDK" })).toBe("AI SDK");
  });

  it("解析本地命令与不可用原因", () => {
    expect(parseLocalSlash("/status")?.command.id).toBe("status");
    const forkCmd = LOCAL_SLASH_COMMANDS.find((c) => c.id === "fork");
    expect(forkCmd).toBeDefined();
    if (!forkCmd) return;
    expect(
      localSlashUnavailable(forkCmd, {
        running: false,
        hasProject: true,
        hasSession: true,
        canFork: false,
      }),
    ).toBe("当前 Agent 不支持分叉");
    expect(
      localSlashUnavailable(forkCmd, {
        running: false,
        hasProject: true,
        hasSession: false,
        canFork: true,
      }),
    ).toBe("发出第一条消息后可用");
  });

  it("支持匹配本地 .agents/skills/ 列表并与 Agent 原生同名 Skill 去重", () => {
    const localSkills: SkillEntry[] = [
      {
        id: "project:%2Frepo:vercel-cli",
        dirName: "vercel-cli",
        name: "vercel-cli",
        description: "项目覆盖版 Vercel CLI",
        scope: "project",
        projectPath: "/repo",
        dirPath: "/repo/.agents/skills/vercel-cli",
        skillFilePath: "/repo/.agents/skills/vercel-cli/SKILL.md",
        isSymlink: false,
        enabled: true,
        extraFileCount: 0,
        updatedAt: "2026-12-05T00:00:00.000Z",
      },
      {
        id: "global:release-check",
        dirName: "release-check",
        name: "发布前检查",
        description: "检查测试与构建",
        scope: "global",
        dirPath: "~/.agents/skills/release-check",
        skillFilePath: "~/.agents/skills/release-check/SKILL.md",
        isSymlink: false,
        enabled: true,
        extraFileCount: 1,
        updatedAt: "2026-12-05T00:00:00.000Z",
      },
    ];

    const bare = filterAgentSlash("/", agentCommands, { localSkills });
    expect(bare.localSkills.map((s) => s.dirName)).toEqual(["vercel-cli", "release-check"]);
    // Agent 下发的 vercel-cli 应被本地同名 Skill 去重，仅统计剩余的 ai-sdk
    expect(bare.hiddenSkillCount).toBe(1);

    const byDirName = filterAgentSlash("/release-", agentCommands, { localSkills });
    expect(byDirName.localSkills.map((s) => s.name)).toEqual(["发布前检查"]);
    expect(byDirName.skills).toEqual([]);

    const byCliOnly = filterAgentSlash("/ai", agentCommands, { localSkills });
    expect(byCliOnly.localSkills).toEqual([]);
    expect(byCliOnly.skills.map((s) => s.name)).toEqual(["ai-sdk"]);
  });
});
