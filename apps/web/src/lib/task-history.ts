import type { AgentConnection, ChatServerMessage } from "./agent-connection.ts";

/** 同一条连接补任务历史。重连从头分页，避免实时新消息把历史游标推过缺口。 */
export function watchTaskHistory(
  connection: AgentConnection,
  taskId: string,
  onHistory: (event: ChatServerMessage) => void,
  onStatus: (synced: boolean, error?: string) => void,
): () => void {
  const request = (afterSeq: number) =>
    connection.sendEvent({
      type: "chat.sync",
      sessionId: taskId,
      afterSeq,
    });
  const start = () => {
    onStatus(false);
    request(0);
  };
  const offEvent = connection.onEvent((event) => {
    if (event.type !== "chat.history" || event.sessionId !== taskId) return;
    if (event.error) {
      onStatus(false, event.error.detail);
      return;
    }
    onHistory(event);
    const last = event.messages.at(-1);
    if (event.hasMore && last) request(last.seq);
    else onStatus(true);
  });
  const offReady = connection.onReady(start);
  onStatus(false);
  if (connection.getSnapshot().status.kind === "ready") start();
  return () => {
    offEvent();
    offReady();
  };
}
