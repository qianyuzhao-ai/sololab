import type { MemoryView } from "@sololab/protocol";
import { Button } from "./ui/button.tsx";

export function MemoryList({
  memories,
  onRemove,
  disabled = false,
}: {
  memories: MemoryView[];
  onRemove: (memory: MemoryView) => void;
  disabled?: boolean;
}) {
  if (!memories.length) {
    return (
      <p className="m-0 rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">
        还没有记忆。可以在对话里请这个 agent 记住一件事。
      </p>
    );
  }

  return (
    <ul className="m-0 flex list-none flex-col overflow-hidden rounded-md bg-muted p-0">
      {memories.map((memory) => (
        <li
          key={memory.id}
          className="flex items-start justify-between gap-3 border-border border-t px-4 py-3 first:border-t-0"
        >
          <div className="min-w-0 space-y-1">
            <p className="m-0 break-words text-sm" data-selectable>
              {memory.content}
            </p>
            <p className="m-0 break-words text-muted-foreground text-xs">
              <time dateTime={new Date(memory.createdAt).toISOString()}>
                {new Date(memory.createdAt).toLocaleString("zh-CN")}
              </time>
              {" · "}
              {memory.sourceSession === "main" ? "直接对话" : `任务会话 ${memory.sourceSession}`}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={`删除记忆：${memory.content}`}
            onClick={() => onRemove(memory)}
          >
            删除
          </Button>
        </li>
      ))}
    </ul>
  );
}
