import type { TaskActionResult, ToolContext } from "./index.ts";

/** 模型先交回结果，本轮用量结算通过后才真的改变 Task 并唤醒主 agent。 */
export function deferTaskReport(context: ToolContext) {
  let pending: { kind: "ask" | "complete"; text: string } | null = null;
  const accept = async (kind: "ask" | "complete", text: string): Promise<TaskActionResult> => {
    if (pending) return { ok: false, error: "本轮已经提交了结果或问题" };
    pending = { kind, text };
    return { ok: true };
  };
  return {
    context: {
      ...context,
      askRequester: (text: string) => accept("ask", text),
      completeTask: (text: string) => accept("complete", text),
    },
    async deliver(): Promise<TaskActionResult | null> {
      if (!pending) return null;
      return pending.kind === "ask"
        ? context.askRequester(pending.text)
        : context.completeTask(pending.text);
    },
  };
}
