import type { CodexClient, v2 } from "@sololab/codex-protocol";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Archive, Ellipsis, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import {
  ProjectPicker,
  projectName,
  readRecentProjects,
  rememberProject,
} from "./project-picker.tsx";

function threadTitle(thread: v2.Thread) {
  return thread.name?.trim() || thread.preview.trim() || "新会话";
}

export function CodexProjects({ client }: { client: CodexClient }) {
  const [projects, setProjects] = useState(readRecentProjects);
  const [active, setActive] = useState<v2.Thread>();
  const [started, setStarted] = useState<v2.Thread[]>([]);
  const [archived, setArchived] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<v2.Thread>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const queryClient = useQueryClient();
  const project = projects[0];
  const list = useInfiniteQuery({
    queryKey: ["codex", "threads", project, archived],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      client.request<v2.ThreadListResponse>("thread/list", {
        cwd: project,
        archived,
        limit: 30,
        sortKey: "updated_at",
        cursor: pageParam,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(project),
    retry: false,
  });
  const listed = list.data?.pages.flatMap((page) => page.data) ?? [];
  const local = archived
    ? []
    : started.filter(
        (thread) => thread.cwd === project && !listed.some((item) => item.id === thread.id),
      );
  const threads = [...new Map([...local, ...listed].map((thread) => [thread.id, thread])).values()];

  function selectProject(path: string) {
    if (path === project) return;
    setProjects(rememberProject(projects, path));
    setArchived(false);
    setActive(undefined);
    setError(undefined);
  }

  async function run(action: () => Promise<void>, failure: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function changeThread(
    thread: v2.Thread,
    method: "thread/archive" | "thread/unarchive" | "thread/delete",
  ) {
    await client.request(method, { threadId: thread.id });
    setStarted((items) => items.filter((item) => item.id !== thread.id));
    setActive((item) => (item?.id === thread.id ? undefined : item));
    queryClient.setQueriesData<typeof list.data>(
      { queryKey: ["codex", "threads", project] },
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            data: page.data.filter((item) => item.id !== thread.id),
          })),
        },
    );
    await queryClient.invalidateQueries({ queryKey: ["codex", "threads", project] });
  }

  return (
    <div className="flex min-h-64 min-w-0 flex-1 overflow-hidden rounded-xl border">
      <aside
        aria-label="项目和会话"
        className="flex w-64 shrink-0 flex-col gap-3 overflow-auto border-r p-3"
      >
        <ProjectPicker
          projects={projects}
          project={project}
          disabled={busy}
          onSelect={selectProject}
          onPick={() =>
            void run(async () => {
              const path = await invoke<string | null>("codex_pick_project");
              if (path) selectProject(path);
            }, "无法选择项目目录。")
          }
        />
        {project && (
          <>
            <div className="flex flex-wrap gap-2 border-t pt-3">
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const { thread } = await client.request<v2.ThreadStartResponse>(
                      "thread/start",
                      {
                        cwd: project,
                        approvalPolicy: "on-request",
                        sandbox: "workspace-write",
                      },
                    );
                    if (thread.cwd !== project) selectProject(thread.cwd);
                    setArchived(false);
                    setStarted((items) => [thread, ...items]);
                    setActive(thread);
                    await queryClient.invalidateQueries({
                      queryKey: ["codex", "threads", project],
                    });
                  }, "无法新建会话，请检查项目目录。")
                }
              >
                <Plus /> 新建会话
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-pressed={archived}
                onClick={() => setArchived((value) => !value)}
              >
                已归档
              </Button>
            </div>
            {list.isPending && (
              <p role="status" className="text-sm text-muted-foreground">
                正在读取会话…
              </p>
            )}
            {list.isError && (
              <div className="flex flex-col items-start gap-1">
                <p role="alert" className="text-sm text-destructive">
                  无法读取会话。
                </p>
                <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
                  重试
                </Button>
              </div>
            )}
            {list.isSuccess && !threads.length && (
              <p className="text-sm text-muted-foreground">
                {archived ? "没有归档会话" : "此项目还没有会话"}
              </p>
            )}
            <ul aria-label={archived ? "归档会话" : "项目会话"} className="flex flex-col gap-1">
              {threads.map((thread) => (
                <li key={thread.id} className="flex min-w-0 items-center">
                  <Button
                    variant={active?.id === thread.id ? "secondary" : "ghost"}
                    className="min-w-0 flex-1 justify-start"
                    aria-pressed={active?.id === thread.id}
                    title={threadTitle(thread)}
                    disabled={busy || archived}
                    onClick={() => {
                      if (thread.id === active?.id) return;
                      if (local.some((item) => item.id === thread.id)) {
                        setActive(thread);
                        return;
                      }
                      void run(async () => {
                        const response = await client.request<v2.ThreadResumeResponse>(
                          "thread/resume",
                          {
                            threadId: thread.id,
                            excludeTurns: true,
                            approvalPolicy: "on-request",
                            sandbox: "workspace-write",
                          },
                        );
                        setActive(response.thread);
                      }, "无法打开会话。");
                    }}
                  >
                    <span className="truncate">{threadTitle(thread)}</span>
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy || local.some((item) => item.id === thread.id)}
                        aria-label={`${threadTitle(thread)}的操作`}
                      >
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() =>
                          void run(
                            () =>
                              changeThread(
                                thread,
                                archived ? "thread/unarchive" : "thread/archive",
                              ),
                            archived ? "无法恢复会话。" : "无法归档会话。",
                          )
                        }
                      >
                        <Archive /> {archived ? "恢复会话" : "归档"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => setDeleteTarget(thread)}
                      >
                        <Trash2 /> 删除
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
            {list.hasNextPage && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy || list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {list.isFetchingNextPage ? "正在加载…" : "加载更多"}
              </Button>
            )}
          </>
        )}
      </aside>
      <section
        aria-label="当前会话"
        className="flex min-w-0 flex-1 flex-col gap-2 overflow-auto p-4"
      >
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <h2 className="break-all text-lg font-semibold">
          {active ? threadTitle(active) : project ? projectName(project) : "打开项目"}
        </h2>
        <p className="break-all text-sm text-muted-foreground" data-selectable>
          {project ?? "选择本地目录后即可查看或创建会话。"}
        </p>
        {project && (
          <p className="text-sm text-muted-foreground">
            {active
              ? local.some((thread) => thread.id === active.id)
                ? "新会话会在发送第一条消息后写入历史。"
                : "会话已打开"
              : "选择已有会话，或新建会话。"}
          </p>
        )}
      </section>
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除会话？</AlertDialogTitle>
            <AlertDialogDescription>
              「{deleteTarget ? threadTitle(deleteTarget) : ""}」将从 Codex 会话历史中删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget)
                  void run(() => changeThread(deleteTarget, "thread/delete"), "无法删除会话。");
              }}
            >
              删除会话
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
