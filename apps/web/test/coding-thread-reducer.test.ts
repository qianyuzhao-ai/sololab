import type { ServerNotification } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import { latestTurnDiff, splitUnifiedDiff } from "../src/lib/coding/diff.ts";
import { type CodingTurn, mergeTurns, reduceThread } from "../src/lib/coding/thread-reducer.ts";
import answer from "./fixtures/codex/answer.json";
import fileAndCommand from "./fixtures/codex/file-and-command.json";
import interrupted from "./fixtures/codex/interrupted.json";

function replay(events: typeof answer | typeof fileAndCommand | typeof interrupted) {
  return events.reduce<CodingTurn[]>((turns, event) => {
    if ("id" in event) return turns;
    return reduceThread(turns, event as ServerNotification);
  }, []);
}

describe("Coding 对话流", () => {
  it("流式错误保留重试状态，回合结束后清除通知", () => {
    const [turn] = replay(answer);
    if (!turn) throw new Error("样本缺少回合");
    const started = { ...turn, status: "inProgress" as const };
    const error = {
      message: "暂时无法生成",
      codexErrorInfo: null,
      additionalDetails: null,
      misalignment: null,
    };
    const pending = reduceThread([started], {
      method: "error",
      params: { threadId: "test", turnId: turn.id, error, willRetry: true },
    });
    expect(pending[0]?.notice).toEqual({ error, willRetry: true });
    const completed = answer.find((event) => event.method === "turn/completed");
    const finished = reduceThread(pending, completed as ServerNotification);
    expect(finished[0]).toMatchObject({ status: "completed", error: null });
    expect(finished[0]?.notice).toBeUndefined();
  });

  it("回合结束后保留汇总 diff，并按改动文件分组", () => {
    const files = latestTurnDiff(replay(fileAndCommand));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ path: "hello.txt", patch: expect.stringContaining("+hi") });
    expect(
      splitUnifiedDiff(
        "diff --git a/旧 文件.ts b/旧 文件.ts\n--- a/旧 文件.ts\t\n+++ /dev/null\n@@ -1 +0,0 @@\n-旧内容\n" +
          "diff --git a/old.ts b/a/new.ts\nrename from old.ts\nrename to a/new.ts\n",
      ).map(({ path }) => path),
    ).toEqual(["旧 文件.ts", "a/new.ts"]);
  });
  it("先显示增量回复，完成时按 ID 合并，不重复插入消息", () => {
    const deltaIndex = answer.findIndex((event) => event.method === "item/agentMessage/delta");
    const [streaming] = replay(answer.slice(0, deltaIndex + 1));
    expect(streaming?.status).toBe("inProgress");
    expect(streaming?.items.at(-1)).toMatchObject({ type: "agentMessage", text: "4" });
    const [completed] = replay(answer);
    expect(completed?.items.map((item) => item.type)).toEqual(["userMessage", "agentMessage"]);
    expect(completed?.status).toBe("completed");
  });

  it("服务端的完成快照只带最后一条回复时仍保留文件和命令步骤", () => {
    const [turn] = replay(fileAndCommand);
    expect(turn?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "fileChange" }),
        expect.objectContaining({ type: "commandExecution", aggregatedOutput: "hi\n" }),
      ]),
    );
    expect(new Set(turn?.items.map((item) => item.id)).size).toBe(turn?.items.length);
  });

  it("已停止的历史状态优先于本地仍在运行的快照", () => {
    const live = replay(interrupted.slice(0, -1));
    const history = replay(interrupted);
    const [turn] = mergeTurns(history, live);
    expect(turn?.status).toBe("interrupted");
    expect(turn?.items.some((item) => item.type === "commandExecution")).toBe(true);
  });
});
