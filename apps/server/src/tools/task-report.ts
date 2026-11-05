import type { ChatError } from "@sololab/protocol";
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
    /**
     * 这一轮的结果要不要交出去。
     * - 没出错：交回结果或问题。
     * - 交回结果的那一步结算后超了预算：照样交回。钱已经花了，结果也拿到了，丢掉最亏；
     *   这个任务本来就结束了，不会再继续花钱。
     * - 提问那一步超了预算：不交。回答问题要接着调模型，正是预算要拦的。
     * - 其他错误：不交。
     *
     * 返回这一轮最终的错误：交回成功就是 null。
     */
    async deliver(error: ChatError | null): Promise<ChatError | null> {
      const overBudgetCompletion =
        error?.code === "budget_exceeded" && pending?.kind === "complete";
      if (error && !overBudgetCompletion) return error;
      if (!pending) return error;
      const result =
        pending.kind === "ask"
          ? await context.askRequester(pending.text)
          : await context.completeTask(pending.text);
      return result.ok ? null : { code: "internal", detail: result.error };
    },
  };
}
