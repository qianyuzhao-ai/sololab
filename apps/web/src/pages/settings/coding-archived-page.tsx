import type { AgentPresetId, ArchivedAgentSession } from "@sololab/desktop/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Folder, RotateCcw, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AgentIcon } from "../../components/provider-icon.tsx";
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
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../../components/ui/empty.tsx";
import { Input } from "../../components/ui/input.tsx";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "../../components/ui/item.tsx";
import { clearComposerDraft, composerDraftKey } from "../../lib/coding/composer-drafts.ts";
import { isNoiseProjectPath, projectDisplayName } from "../../lib/coding/project-grouping.ts";
import { removeSessionSnapshot } from "../../lib/coding/session-cache.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";

const PRESET_LABELS: Record<AgentPresetId, string> = {
  agy: "Antigravity",
  grok: "Grok Build",
  codex: "Codex",
  claude: "Claude Code",
  pi: "Pi",
  custom: "自定义 Agent",
};

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatArchivedAt(iso: string): string {
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? dateFormatter.format(new Date(ts)) : iso;
}

function sessionTitle(item: ArchivedAgentSession): string {
  const trimmed = item.title?.trim();
  return trimmed || "新会话";
}

function sessionProjectLabel(cwd?: string): string {
  if (!cwd?.trim()) return "无项目";
  if (isNoiseProjectPath(cwd) || cwd.endsWith("/agent-scratch")) return "无项目";
  return projectDisplayName(cwd);
}

export function CodingArchivedSettingsPage() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<ArchivedAgentSession>();

  const archivedQuery = useQuery({
    queryKey: ["agent", "archived-sessions"],
    enabled: isDesktop,
    queryFn: () => desktop().agent.listArchivedSessions(),
    staleTime: 10_000,
    retry: false,
  });

  const items = archivedQuery.data ?? [];

  const filtered = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return items;
    return items.filter((item) => {
      const haystack = [
        sessionTitle(item),
        sessionProjectLabel(item.cwd),
        item.cwd ?? "",
        PRESET_LABELS[item.presetId] ?? item.presetId,
      ]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [items, query]);

  async function handleRestore(item: ArchivedAgentSession) {
    const key = `${item.presetId}:${item.sessionId}`;
    setBusyKey(key);
    try {
      await desktop().agent.unarchiveSession({
        sessionId: item.sessionId,
        presetId: item.presetId,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      ]);
      const projectLabel = sessionProjectLabel(item.cwd);
      toast.success(`已恢复「${sessionTitle(item)}」至 ${projectLabel}`);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "无法恢复对话。");
    } finally {
      setBusyKey(undefined);
    }
  }

  async function handleDelete(item: ArchivedAgentSession) {
    const key = `${item.presetId}:${item.sessionId}`;
    setBusyKey(key);
    try {
      await desktop().agent.deleteSession({
        sessionId: item.sessionId,
        presetId: item.presetId,
      });
      clearComposerDraft(composerDraftKey({ sessionId: item.sessionId }));
      removeSessionSnapshot(item.presetId, item.sessionId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      ]);
      toast.success("已永久删除对话");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "无法删除对话。");
    } finally {
      setBusyKey(undefined);
      setDeleteTarget(undefined);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">已归档对话</h1>
        <p className="m-0 text-sm text-muted-foreground">
          已归档的对话不会出现在 Coding
          侧栏，也无法继续发送消息。恢复后会回到原来的项目或「最近」列表。
        </p>
      </header>

      {!isDesktop ? (
        <Empty className="border border-dashed border-border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Archive />
            </EmptyMedia>
            <EmptyTitle>仅在桌面客户端可用</EmptyTitle>
            <EmptyDescription>
              请在 Mac 端 SoloLab 中查看和管理已归档的 Coding 对话。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : archivedQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          正在读取已归档对话…
        </p>
      ) : archivedQuery.isError ? (
        <Card className="border border-border bg-muted py-0 ring-0">
          <CardContent className="flex items-center justify-between gap-4 py-6">
            <p role="alert" className="m-0 text-sm text-destructive">
              {archivedQuery.error instanceof Error
                ? archivedQuery.error.message
                : "无法读取已归档对话，请稍后重试。"}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void archivedQuery.refetch()}
            >
              重试
            </Button>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Empty className="border border-dashed border-border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Archive />
            </EmptyMedia>
            <EmptyTitle>暂无已归档对话</EmptyTitle>
            <EmptyDescription>
              在 Coding 左侧会话菜单点击「归档」，对话会收纳到这里，随时可以恢复。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="按标题、项目或 Agent 搜索已归档对话…"
              aria-label="搜索已归档对话"
              className="pl-9"
            />
          </div>

          {filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">没有匹配的已归档对话</p>
          ) : (
            <Card className="gap-0 border border-border bg-muted py-0 ring-0">
              <CardContent className="divide-y divide-border">
                {filtered.map((item) => {
                  const key = `${item.presetId}:${item.sessionId}`;
                  const busy = busyKey === key;
                  const projectLabel = sessionProjectLabel(item.cwd);
                  return (
                    <Item key={key} className="gap-4 rounded-none border-0 px-0 py-3">
                      <ItemContent className="min-w-0">
                        <ItemTitle className="truncate">{sessionTitle(item)}</ItemTitle>
                        <ItemDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <span className="inline-flex items-center gap-1">
                            <AgentIcon presetId={item.presetId} className="size-3.5" />
                            {PRESET_LABELS[item.presetId] ?? item.presetId}
                          </span>
                          <span className="inline-flex items-center gap-1" title={item.cwd}>
                            <Folder aria-hidden="true" className="size-3" />
                            {projectLabel}
                          </span>
                          <span>归档于 {formatArchivedAt(item.archivedAt)}</span>
                        </ItemDescription>
                      </ItemContent>
                      <ItemActions className="ml-auto shrink-0 gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleRestore(item)}
                        >
                          <RotateCcw className="size-3.5" />
                          恢复
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-destructive"
                          aria-label={`删除 ${sessionTitle(item)}`}
                          title="删除对话"
                          disabled={busy}
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </ItemActions>
                    </Item>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除对话？</AlertDialogTitle>
            <AlertDialogDescription>
              「{deleteTarget ? sessionTitle(deleteTarget) : ""}」将从 SoloLab
              中永久移除，此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget) void handleDelete(deleteTarget);
              }}
            >
              删除对话
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
