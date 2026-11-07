import type { CodexClient, v2 } from "@sololab/codex-protocol";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, Folder, MessageSquare, Terminal } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { CodingTimeline } from "./coding-timeline.tsx";
import { projectName } from "./project-picker.tsx";

async function readPreview(): Promise<v2.ThreadItem[]> {
  const { default: events } = await import("../../../test/fixtures/codex/file-and-command.json");
  return events.flatMap((event) =>
    event.method === "item/completed" && event.params.item
      ? [event.params.item as v2.ThreadItem]
      : [],
  );
}

export function CodingMain({
  client,
  project,
  thread,
  title,
  isNew,
  error,
}: {
  client: CodexClient;
  project?: string;
  thread?: v2.Thread;
  title: string;
  isNew: boolean;
  error?: string;
}) {
  const [preview, setPreview] = useState(false);
  const history = useQuery({
    queryKey: ["codex", "thread-preview", thread?.id],
    queryFn: async () => {
      if (!thread) return [];
      const result = await client.request<v2.ThreadReadResponse>("thread/read", {
        threadId: thread.id,
        includeTurns: true,
      });
      return result.thread.turns.flatMap((turn) => turn.items);
    },
    enabled: Boolean(thread) && !isNew && !preview,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const example = useQuery({
    queryKey: ["codex", "design-preview"],
    queryFn: import.meta.env.DEV ? readPreview : undefined,
    enabled: import.meta.env.DEV && preview,
    staleTime: Infinity,
  });
  const query = preview ? example : history;
  const items = preview || (thread && !isNew) ? (query.data ?? []) : [];
  const loading = (preview || (thread && !isNew)) && query.isPending;

  return (
    <section aria-label="当前会话" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <header className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate text-base font-semibold">{preview ? "示例会话" : title}</h2>
          {(preview || project) && (
            <p
              title={project}
              className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
            >
              <Folder className="size-3.5 shrink-0" />
              <span className="truncate">
                {preview ? "示例项目" : project && projectName(project)}
              </span>
            </p>
          )}
        </div>
        {import.meta.env.DEV && (
          <Button
            variant="ghost"
            className="hover:bg-foreground/20!"
            size="sm"
            aria-pressed={preview}
            onClick={() => setPreview(!preview)}
          >
            {preview ? "退出预览" : "预览示例"}
          </Button>
        )}
      </header>

      {error && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex min-h-full max-w-190 flex-col px-5 py-6">
          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              正在读取对话…
            </p>
          ) : query.isError && (preview || (thread && !isNew)) ? (
            <div className="flex flex-col items-start gap-2">
              <p role="alert" className="text-sm text-destructive">
                无法读取对话。
              </p>
              <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                重试
              </Button>
            </div>
          ) : items.length ? (
            <CodingTimeline items={items} />
          ) : (
            <div className="m-auto flex max-w-80 flex-col items-center gap-2 text-center">
              <span className="mb-2 grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
                {thread ? <Terminal className="size-5" /> : <MessageSquare className="size-5" />}
              </span>
              <h3 className="text-lg font-semibold">
                {thread ? "从第一条消息开始" : project ? "打开一个会话" : "打开一个项目"}
              </h3>
              <p className="text-sm text-muted-foreground">
                {thread
                  ? "对话和执行记录会显示在这里。"
                  : project
                    ? "从左侧选择已有会话，或新建会话。"
                    : "从左侧选择本地目录，开始一个 Coding 会话。"}
              </p>
            </div>
          )}
        </div>
      </div>

      {(thread || preview) && (
        <footer className="shrink-0 px-5 pb-4">
          <div className="mx-auto flex max-w-180 flex-col gap-2 rounded-bubble border border-border bg-card p-2">
            <Textarea
              disabled
              aria-label="Coding 消息"
              placeholder="描述你想完成的任务"
              rows={2}
              className="min-h-12 resize-none border-0 bg-transparent shadow-none disabled:bg-transparent"
            />
            <div className="flex items-center justify-between gap-2 pl-2">
              <div className="flex flex-wrap items-center gap-2">
                {(preview || thread?.model) && (
                  <Badge variant="secondary">{preview ? "Codex" : thread?.model}</Badge>
                )}
                {(preview || thread?.reasoningEffort) && (
                  <Badge variant="outline">{preview ? "低推理" : thread?.reasoningEffort}</Badge>
                )}
                <span className="text-xs text-muted-foreground">输入区预览</span>
              </div>
              <Button disabled size="icon" aria-label="发送消息">
                <ArrowUp />
              </Button>
            </div>
          </div>
        </footer>
      )}
    </section>
  );
}
