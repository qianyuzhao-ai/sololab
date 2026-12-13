import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { SessionNotification } from "@sololab/agent-protocol";
import { afterEach, describe, expect, it } from "vitest";
import { AgySubagentWatcher, resolveAgyBrainBaseDir } from "../src/main/agy-subagent-watcher.ts";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(20);
  }
  throw new Error("Timed out waiting for condition");
}

describe("AgySubagentWatcher", () => {
  const tempDirs: string[] = [];
  const watchers: AgySubagentWatcher[] = [];

  afterEach(() => {
    for (const watcher of watchers.splice(0)) {
      watcher.stopAll();
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("解析 agy 启动参数中的 --gemini-dir 与 --app-data-dir", () => {
    expect(resolveAgyBrainBaseDir(["acp"], "/Users/demo")).toBe(
      "/Users/demo/.gemini/antigravity-cli/brain",
    );
    expect(
      resolveAgyBrainBaseDir(
        ["acp", "--gemini-dir", ".custom-gemini", "--app_data_dir=my-cli"],
        "/Users/demo",
      ),
    ).toBe("/Users/demo/.custom-gemini/my-cli/brain");
  });

  it("增量同步子智能体本地 transcript_full.jsonl 的思考、工具步骤、汇报与终态，并支持 send_message 唤醒", async () => {
    const root = mkdtempSync(join(tmpdir(), "sololab-agy-subagent-"));
    tempDirs.push(root);

    const logsDir = join(
      root,
      ".gemini",
      "antigravity-cli",
      "brain",
      "child-conv-1",
      ".system_generated",
      "logs",
    );
    mkdirSync(logsDir, { recursive: true });
    const fullTranscriptPath = join(logsDir, "transcript_full.jsonl");
    const compactTranscriptPath = join(logsDir, "transcript.jsonl");
    const worktreeDir = join(root, "worktree-branch-1");

    writeFileSync(
      fullTranscriptPath,
      `${[
        JSON.stringify({
          step_index: 0,
          source: "AGENT",
          type: "USER_INPUT",
          status: "DONE",
          created_at: "2026-12-13T10:00:00Z",
          content: "Survey package.json",
        }),
        JSON.stringify({
          step_index: 1,
          source: "MODEL",
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: "2026-12-13T10:00:02Z",
          thinking: "先读取根目录 package.json。",
          tool_calls: [
            {
              name: "read_file",
              args: { Path: "/repo/package.json" },
            },
          ],
        }),
      ].join("\n")}\n`,
    );
    writeFileSync(compactTranscriptPath, "");

    const notifications: SessionNotification[] = [];
    const watcher = new AgySubagentWatcher({
      homeDir: root,
      pollIntervalMs: 25,
      onNotification: (_parentId, _childId, notification) => {
        notifications.push(notification);
      },
    });
    watchers.push(watcher);

    watcher.observeSessionUpdate(
      {
        sessionId: "parent-sess-1",
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "tc-invoke-1",
          name: "invoke_subagent",
          title: "Run invoke_subagent",
          status: "completed",
          rawInput: {
            TypeName: "research",
            Role: "Package Surveyor",
            Prompt: "Survey package.json",
            Workspace: "branch",
          },
          content: [
            {
              type: "content",
              content: {
                type: "text",
                text: `Created the following subagents:\n${JSON.stringify([
                  {
                    conversation_id: "child-conv-1",
                    log_absolute_uri: pathToFileURL(compactTranscriptPath).href,
                    workspace_uris: [pathToFileURL(worktreeDir).href],
                  },
                ])}\nThe subagents will send you a message when they have completed their task.`,
              },
            },
          ],
        },
      },
      ["acp"],
    );

    // 1. 先收到初始 running 快照、子智能体思考分片与 in_progress 的 read_file 工具调用
    await waitFor(() =>
      notifications.some(
        (n) => n.sessionId === "child-conv-1" && n.update.sessionUpdate === "tool_call",
      ),
    );

    expect(notifications[0]).toMatchObject({
      sessionId: "parent-sess-1",
      update: {
        sessionUpdate: "subagent_update",
        sessionId: "child-conv-1",
        title: "Package Surveyor",
        cwd: worktreeDir,
        state: { state: "running" },
      },
    });
    expect(
      notifications.find(
        (n) => n.sessionId === "child-conv-1" && n.update.sessionUpdate === "tool_call",
      )?.update,
    ).toMatchObject({
      sessionUpdate: "tool_call",
      name: "read_file",
      title: "Read package.json",
      kind: "read",
      status: "in_progress",
    });

    // 2. 追加工具完成与最终汇报步骤后，自动推送 tool_call_update、agent_message_chunk 与 idle 终态
    appendFileSync(
      fullTranscriptPath,
      `${[
        JSON.stringify({
          step_index: 2,
          source: "MODEL",
          type: "GENERIC",
          status: "DONE",
          created_at: "2026-12-13T10:00:04Z",
          content: '{"name":"sololab"}',
        }),
        JSON.stringify({
          step_index: 3,
          source: "MODEL",
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: "2026-12-13T10:00:08Z",
          content: "核查完毕：根包名为 `sololab`。",
        }),
      ].join("\n")}\n`,
    );

    await waitFor(() =>
      notifications.some(
        (n) =>
          n.sessionId === "parent-sess-1" &&
          n.update.sessionUpdate === "subagent_update" &&
          n.update.state?.state === "idle",
      ),
    );

    expect(
      notifications.find(
        (n) => n.sessionId === "child-conv-1" && n.update.sessionUpdate === "tool_call_update",
      )?.update,
    ).toMatchObject({
      sessionUpdate: "tool_call_update",
      status: "completed",
    });
    expect(
      notifications.find(
        (n) => n.sessionId === "child-conv-1" && n.update.sessionUpdate === "agent_message_chunk",
      )?.update,
    ).toMatchObject({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "核查完毕：根包名为 `sololab`。" },
    });

    // 3. 父会话通过 send_message 追加指令时，重新唤醒子智能体同步后续步骤
    watcher.observeSessionUpdate({
      sessionId: "parent-sess-1",
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "tc-followup-1",
        name: "send_message",
        title: "Run send_message",
        status: "completed",
        rawInput: {
          Recipient: "child-conv-1",
          Message: "再确认一下引擎版本要求",
        },
      },
    });

    appendFileSync(
      fullTranscriptPath,
      `${[
        JSON.stringify({
          step_index: 4,
          source: "AGENT",
          type: "USER_INPUT",
          status: "DONE",
          created_at: "2026-12-13T10:00:10Z",
          content: "再确认一下引擎版本要求",
        }),
        JSON.stringify({
          step_index: 5,
          source: "MODEL",
          type: "PLANNER_RESPONSE",
          status: "DONE",
          created_at: "2026-12-13T10:00:12Z",
          content: "Node 版本要求 `>=22`。",
        }),
      ].join("\n")}\n`,
    );

    await waitFor(() =>
      notifications.some(
        (n) =>
          n.sessionId === "child-conv-1" &&
          n.update.sessionUpdate === "agent_message_chunk" &&
          n.update.content.type === "text" &&
          n.update.content.text.includes("Node 版本要求"),
      ),
    );
  });
});
