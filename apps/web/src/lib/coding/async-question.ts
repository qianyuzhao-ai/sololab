import type { v2 } from "@sololab/codex-protocol";

/**
 * Codex 的「异步提问」（request_user_input_async）：问题作为一条 agent 消息发出来，
 * 带 `questions`，轮次不等你回答就继续跑，通常还会再补一句「请选择……」。
 * 你之后回答，就是发一条新消息。
 *
 * 所以提问不一定是这一轮的最后一条消息。这里找这一轮里还能回答的那个提问：
 * 最后一条带 `questions` 的 agent 消息，而且它后面你还没发过消息。
 * answerable 由外面传：只有最新一轮、而且没有别的待回答问题时才是 true。
 */
export function findOpenQuestion(
  items: v2.ThreadItem[],
  answerable: boolean,
): v2.ThreadItem | undefined {
  if (!answerable) return undefined;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!item || item.type === "userMessage") return undefined;
    if (item.type === "agentMessage" && item.questions?.length) return item;
  }
  return undefined;
}
