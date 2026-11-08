import type { ServerNotification, v2 } from "@sololab/codex-protocol";

export type ReplyTiming = { startedAtMs?: number | null; completedAtMs?: number | null };

export type CodingTurn = Pick<v2.Turn, "id" | "items" | "status" | "error"> & {
  startedAt?: number | null;
  durationMs?: number | null;
  diff?: string;
  notice?: Pick<v2.ErrorNotification, "error" | "willRetry">;
  replyTimings?: Record<string, ReplyTiming>;
};

function mergeItems(previous: v2.ThreadItem[], incoming: v2.ThreadItem[]) {
  return [...new Map([...previous, ...incoming].map((item) => [item.id, item])).values()];
}

export function mergeTurns(history: CodingTurn[], live: CodingTurn[]): CodingTurn[] {
  const turns = new Map(history.map((turn) => [turn.id, turn]));
  for (const turn of live) {
    const saved = turns.get(turn.id);
    if (!saved) {
      turns.set(turn.id, turn);
      continue;
    }
    if (saved.status !== "inProgress" && turn.status === "inProgress") {
      turns.set(turn.id, {
        ...saved,
        diff: turn.diff ?? saved.diff,
        replyTimings: turn.replyTimings,
        items: mergeItems(turn.items, saved.items),
      });
    } else {
      turns.set(turn.id, {
        ...turn,
        startedAt: turn.startedAt ?? saved.startedAt,
        durationMs: turn.durationMs ?? saved.durationMs,
        diff: turn.diff ?? saved.diff,
        items: mergeItems(saved.items, turn.items),
      });
    }
  }
  return [...turns.values()];
}

function updateTurn(turns: CodingTurn[], id: string, update: (turn: CodingTurn) => CodingTurn) {
  const current = turns.find((turn) => turn.id === id);
  const next = update(current ?? { id, status: "inProgress", error: null, items: [] });
  return current ? turns.map((turn) => (turn.id === id ? next : turn)) : [...turns, next];
}

function updateItem(
  turns: CodingTurn[],
  turnId: string,
  itemId: string,
  update: (item: v2.ThreadItem) => v2.ThreadItem,
) {
  return updateTurn(turns, turnId, (turn) => ({
    ...turn,
    items: turn.items.map((item) => (item.id === itemId ? update(item) : item)),
  }));
}

export function reduceThread(turns: CodingTurn[], event: ServerNotification): CodingTurn[] {
  switch (event.method) {
    case "error": {
      const { turnId, error, willRetry } = event.params;
      if (!turnId) return turns;
      return updateTurn(turns, turnId, (turn) => ({ ...turn, notice: { error, willRetry } }));
    }
    case "turn/diff/updated":
      return updateTurn(turns, event.params.turnId, (turn) => ({
        ...turn,
        diff: event.params.diff,
      }));
    case "turn/started":
    case "turn/completed": {
      const { turn } = event.params;
      return updateTurn(turns, turn.id, (previous) => ({
        id: turn.id,
        status: turn.status,
        error: turn.error ?? (turn.status === "failed" ? (previous.notice?.error ?? null) : null),
        startedAt: turn.startedAt ?? previous.startedAt,
        durationMs: turn.durationMs ?? previous.durationMs,
        ...(previous.diff !== undefined && { diff: previous.diff }),
        ...(previous.replyTimings && { replyTimings: previous.replyTimings }),
        items: mergeItems(previous.items, turn.items),
      }));
    }
    case "item/started":
    case "item/completed": {
      const { turnId, item } = event.params;
      const timing =
        event.method === "item/started"
          ? { startedAtMs: event.params.startedAtMs }
          : { completedAtMs: event.params.completedAtMs };
      return updateTurn(turns, turnId, (turn) => ({
        ...turn,
        items: mergeItems(turn.items, [item]),
        ...(item.type === "agentMessage" && {
          replyTimings: {
            ...turn.replyTimings,
            [item.id]: { ...turn.replyTimings?.[item.id], ...timing },
          },
        }),
      }));
    }
    case "item/agentMessage/delta":
    case "item/plan/delta": {
      const { turnId, itemId, delta } = event.params;
      return updateItem(turns, turnId, itemId, (item) =>
        item.type === "agentMessage" || item.type === "plan"
          ? { ...item, text: item.text + delta }
          : item,
      );
    }
    case "item/commandExecution/outputDelta": {
      const { turnId, itemId, delta } = event.params;
      return updateItem(turns, turnId, itemId, (item) =>
        item.type === "commandExecution"
          ? { ...item, aggregatedOutput: (item.aggregatedOutput ?? "") + delta }
          : item,
      );
    }
    case "item/fileChange/patchUpdated": {
      const { turnId, itemId, changes } = event.params;
      return updateItem(turns, turnId, itemId, (item) =>
        item.type === "fileChange" ? { ...item, changes } : item,
      );
    }
    case "item/reasoning/summaryTextDelta": {
      const { turnId, itemId, delta, summaryIndex } = event.params;
      return updateItem(turns, turnId, itemId, (item) => {
        if (item.type !== "reasoning") return item;
        const summary = [...item.summary];
        summary[summaryIndex] = (summary[summaryIndex] ?? "") + delta;
        return { ...item, summary };
      });
    }
    default:
      return turns;
  }
}
