import type { CodexConnection, v2 } from "@sololab/codex-protocol";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { retryCodexBusy } from "./retry-busy.ts";
import type { CodingTurn } from "./thread-reducer.ts";

export type QueuedTurn = {
  id: string;
  afterTurnId: string;
  label: string;
  params: v2.TurnStartParams;
  status: "waiting" | "sending" | "failed";
};

export function useTurnQueue(client: CodexConnection) {
  const queryClient = useQueryClient();
  const entries = useRef<QueuedTurn[]>([]);
  const [queue, setQueue] = useState<QueuedTurn[]>([]);

  const update = useCallback((next: QueuedTurn[]) => {
    entries.current = next;
    setQueue(next);
  }, []);

  const drain = useCallback(
    async function sendNext(threadId: string, completedId: string) {
      const entry = entries.current.find((item) => item.params.threadId === threadId);
      if (entry?.status !== "waiting" || entry.afterTurnId !== completedId || client.closed) return;
      const key = ["codex", "thread-live", threadId];
      const latestTurn = queryClient.getQueryData<CodingTurn[]>(key)?.at(-1);
      if (latestTurn && latestTurn.id !== completedId && latestTurn.status === "inProgress") {
        update(
          entries.current.map((item) =>
            item.params.threadId === threadId ? { ...item, afterTurnId: latestTurn.id } : item,
          ),
        );
        return;
      }
      const setStatus = (status: QueuedTurn["status"]) =>
        update(entries.current.map((item) => (item.id === entry.id ? { ...item, status } : item)));
      setStatus("sending");
      try {
        const { turn } = await retryCodexBusy(() =>
          client.request<v2.TurnStartResponse>("turn/start", entry.params),
        );
        update(
          entries.current
            .filter((item) => item.id !== entry.id)
            .map((item) =>
              item.params.threadId === threadId ? { ...item, afterTurnId: turn.id } : item,
            ),
        );
        const completed = queryClient
          .getQueryData<CodingTurn[]>(key)
          ?.find((item) => item.id === turn.id);
        queryClient.setQueryData<CodingTurn[]>(key, (previous = []) =>
          previous.some((item) => item.id === turn.id) ? previous : [...previous, turn],
        );
        if ((completed ?? turn).status !== "inProgress") void sendNext(threadId, turn.id);
      } catch {
        setStatus("failed");
      }
    },
    [client, queryClient, update],
  );

  useEffect(
    () =>
      client.on("turn/completed", ({ threadId, turn }) => {
        void drain(threadId, turn.id);
      }),
    [client, drain],
  );

  function enqueue(entry: Omit<QueuedTurn, "status">) {
    update([...entries.current, { ...entry, status: "waiting" }]);
    const turn = queryClient
      .getQueryData<CodingTurn[]>(["codex", "thread-live", entry.params.threadId])
      ?.find((item) => item.id === entry.afterTurnId);
    if (turn && turn.status !== "inProgress") void drain(entry.params.threadId, turn.id);
  }

  function remove(id: string) {
    const entry = entries.current.find((item) => item.id === id);
    if (!entry || entry.status === "sending") return;
    update(entries.current.filter((item) => item.id !== id));
    if (entry.status === "failed") void drain(entry.params.threadId, entry.afterTurnId);
  }

  function retry(id: string) {
    const entry = entries.current.find((item) => item.id === id);
    if (entry?.status !== "failed") return;
    update(entries.current.map((item) => (item.id === id ? { ...item, status: "waiting" } : item)));
    void drain(entry.params.threadId, entry.afterTurnId);
  }

  return { queue, enqueue, remove, retry };
}
