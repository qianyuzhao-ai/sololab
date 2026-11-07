import type { MemoryView } from "@sololab/protocol";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { MemoryList } from "../../components/memory-list.tsx";
import { Button } from "../../components/ui/button.tsx";
import { memoryApi } from "../../lib/api.ts";

export function AgentMemories({ agentId }: { agentId: string }) {
  const client = useQueryClient();
  const queryKey = ["memories", agentId];
  const [selection, setSelection] = useState<MemoryView | "all" | null>(null);
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => memoryApi.list(agentId, pageParam),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const remove = useMutation({
    mutationFn: (target: MemoryView | "all") =>
      memoryApi.remove(agentId, target === "all" ? undefined : target.id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
      setSelection(null);
    },
  });
  const memories = query.data?.pages.flatMap((page) => page.memories) ?? [];
  const all = selection === "all";
  function confirm(target: MemoryView | "all") {
    remove.reset();
    setSelection(target);
  }

  return (
    <section aria-labelledby="agent-memory-title" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="agent-memory-title" className="m-0 font-semibold text-base">
            记忆
          </h2>
          <p className="mt-1 mb-0 text-muted-foreground text-sm">
            这个 agent 在对话或任务中记下的内容。
          </p>
        </div>
        {memories.length > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => confirm("all")}>
            清空记忆
          </Button>
        )}
      </div>
      {query.isPending && (
        <p className="m-0 text-muted-foreground text-sm" role="status">
          正在读取记忆…
        </p>
      )}
      {query.error && (
        <p className="m-0 text-sm text-status-failed" role="alert">
          {query.error.message}
        </p>
      )}
      {query.data && (
        <MemoryList memories={memories} onRemove={confirm} disabled={remove.isPending} />
      )}
      {query.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={query.isFetching}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? "正在加载…" : "加载更多记忆"}
        </Button>
      )}
      <Dialog
        size="s"
        open={selection !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setSelection(null);
        }}
        title={all ? "清空这个 agent 的记忆？" : "删除这条记忆？"}
        description={all ? "会删除这个 agent 记下的全部内容，无法恢复。" : "这条记忆会永久删除。"}
        footer={
          <div className="ml-auto flex gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={remove.isPending}
              onClick={() => setSelection(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => selection && remove.mutate(selection)}
            >
              {remove.isPending ? "正在删除…" : all ? "清空" : "删除"}
            </Button>
          </div>
        }
      >
        {selection && selection !== "all" && (
          <p className="m-0 break-words text-sm">{selection.content}</p>
        )}
        {remove.error && (
          <p className="m-0 text-sm text-status-failed" role="alert">
            {remove.error.message}
          </p>
        )}
      </Dialog>
    </section>
  );
}
