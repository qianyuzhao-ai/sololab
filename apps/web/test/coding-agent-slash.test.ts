import type { AvailableCommand } from "@sololab/desktop/api";
import { describe, expect, it } from "vitest";
import {
  agentSlashText,
  filterAgentSlash,
  LOCAL_SLASH_COMMANDS,
  localSlashUnavailable,
  parseLocalSlash,
} from "../src/lib/coding/agent-slash.ts";

const agentCommands: AvailableCommand[] = [
  { name: "new", description: "重名命令应该去重" },
  { name: "compact", description: "压缩上下文" },
  { name: "review", description: "代码审查", input: { hint: "分支或提交" } },
];

describe("ACP 斜杠命令", () => {
  it("只识别单行以 / 开头的输入", () => {
    expect(agentSlashText("/diff")).toBe("diff");
    expect(agentSlashText("hello")).toBeUndefined();
    expect(agentSlashText("/diff\nsecond")).toBeUndefined();
  });

  it("合并工作台内置命令与 Agent 下发命令，并过滤重名项", () => {
    const all = filterAgentSlash("/", agentCommands);
    expect(all.local.length).toBe(LOCAL_SLASH_COMMANDS.length);
    expect(all.agent.map((c) => c.name)).toEqual(["compact", "review"]);

    const filtered = filterAgentSlash("/com", agentCommands);
    expect(filtered.local).toEqual([]);
    expect(filtered.agent.map((c) => c.name)).toEqual(["compact"]);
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
});
