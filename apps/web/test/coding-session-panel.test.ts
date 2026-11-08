import type { v2 } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import type { CodingTurn } from "../src/lib/coding/thread-reducer.ts";
import { backgroundCommands } from "../src/pages/coding/coding-session-panel.tsx";

function command(id: string, status: string, processId: string | null) {
  return {
    type: "commandExecution",
    id,
    command: `cmd ${id}`,
    cwd: "/p",
    processId,
    source: "agent",
    status,
    commandActions: [],
    aggregatedOutput: null,
    exitCode: null,
    durationMs: null,
  } as unknown as v2.ThreadItem;
}

describe("后台任务", () => {
  it("只算还在跑、有进程号的命令，回合结束了也算", () => {
    const turns: CodingTurn[] = [
      {
        id: "t1",
        status: "completed",
        error: null,
        items: [
          command("dev", "inProgress", "42"),
          command("ls", "completed", "43"),
          command("quick", "inProgress", null),
        ],
      },
    ];
    expect(backgroundCommands(turns).map((item) => item.id)).toEqual(["dev"]);
  });
});
