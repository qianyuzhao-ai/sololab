import type { AgentPresetId, ArchivedAgentSession } from "@sololab/desktop/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Folder, HardDrive, Loader2, RotateCcw, Search, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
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
import { removeSessionConfigChoices } from "../../lib/coding/agent-config-options.ts";
import { clearComposerDraft, composerDraftKey } from "../../lib/coding/composer-drafts.ts";
import { isNoiseProjectPath, projectDisplayName } from "../../lib/coding/project-grouping.ts";
import { removeSessionSentImages, removeSessionSnapshot } from "../../lib/coding/session-cache.ts";
import { removeUnreadSessionIdFromStorage } from "../../lib/coding/session-unread.ts";
import { removeSessionFromManualOrder } from "../../lib/coding/sidebar-view.ts";
import { formatLocaleDate, type MessageKey, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function CodingArchivedSettingsPage() {
  const { t, locale } = useT();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<ArchivedAgentSession>();
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);
  const [purgingDeleted, setPurgingDeleted] = useState(false);

  const presetLabel = useCallback(
    (id: AgentPresetId): string => {
      const key = `settings.agentPreset.${id}` as MessageKey;
      return t(key);
    },
    [t],
  );

  const formatArchivedAt = useCallback(
    (iso: string): string => {
      const ts = Date.parse(iso);
      if (!Number.isFinite(ts)) return iso;
      return formatLocaleDate(
        ts,
        { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" },
        locale,
      );
    },
    [locale],
  );

  const sessionTitle = useCallback(
    (item: ArchivedAgentSession): string => {
      const trimmed = item.title?.trim();
      return trimmed || t("settings.archived.newSession");
    },
    [t],
  );

  const sessionProjectLabel = useCallback(
    (cwd?: string): string => {
      if (!cwd?.trim()) return t("settings.archived.noProject");
      if (isNoiseProjectPath(cwd) || cwd.endsWith("/agent-scratch")) {
        return t("settings.archived.noProject");
      }
      return projectDisplayName(cwd);
    },
    [t],
  );

  const archivedQuery = useQuery({
    queryKey: ["agent", "archived-sessions"],
    enabled: isDesktop,
    queryFn: () => desktop().agent.listArchivedSessions(),
    staleTime: 10_000,
    retry: false,
  });

  const deletedQuery = useQuery({
    queryKey: ["agent", "deleted-sessions"],
    enabled: isDesktop,
    queryFn: () => desktop().agent.listDeletedSessions(),
    staleTime: 10_000,
    retry: false,
  });

  const items = archivedQuery.data ?? [];
  const deletedItems = deletedQuery.data ?? [];

  const filtered = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return items;
    return items.filter((item) => {
      const haystack = [
        sessionTitle(item),
        sessionProjectLabel(item.cwd),
        item.cwd ?? "",
        presetLabel(item.presetId),
      ]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [items, presetLabel, query, sessionProjectLabel, sessionTitle]);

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
      toast.success(
        t("settings.archived.restoredToast", {
          title: sessionTitle(item),
          project: projectLabel,
        }),
      );
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.archived.restoreError"));
    } finally {
      setBusyKey(undefined);
    }
  }

  async function handleDelete(item: ArchivedAgentSession) {
    const key = `${item.presetId}:${item.sessionId}`;
    setBusyKey(key);
    try {
      const result = await desktop().agent.deleteSession({
        sessionId: item.sessionId,
        presetId: item.presetId,
      });
      clearComposerDraft(composerDraftKey({ sessionId: item.sessionId }));
      removeSessionSnapshot(item.presetId, item.sessionId);
      removeSessionSentImages(item.presetId, item.sessionId);
      removeSessionConfigChoices(item.presetId, item.sessionId);
      removeUnreadSessionIdFromStorage(item.sessionId);
      removeSessionFromManualOrder(item.sessionId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agent", "archived-sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["agent", "deleted-sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      ]);
      if (result?.mode === "hidden") {
        toast.info(t("settings.archived.deletedHiddenToast"));
      } else {
        toast.success(t("settings.archived.deletedToast"));
      }
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.archived.deleteError"));
    } finally {
      setBusyKey(undefined);
      setDeleteTarget(undefined);
    }
  }

  async function handlePurgeDeleted() {
    setPurgeConfirmOpen(false);
    setPurgingDeleted(true);
    const snapshot = [...deletedItems];
    try {
      const result = await desktop().agent.purgeDeletedSessions();
      const failedKeys = new Set(result.failed.map((f) => `${f.presetId}:${f.sessionId}`));
      for (const entry of snapshot) {
        if (failedKeys.has(`${entry.presetId}:${entry.sessionId}`)) continue;
        clearComposerDraft(composerDraftKey({ sessionId: entry.sessionId }));
        removeSessionSnapshot(entry.presetId, entry.sessionId);
        removeSessionSentImages(entry.presetId, entry.sessionId);
        removeSessionConfigChoices(entry.presetId, entry.sessionId);
        removeUnreadSessionIdFromStorage(entry.sessionId);
        removeSessionFromManualOrder(entry.sessionId);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agent", "deleted-sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["agent", "sessions"] }),
      ]);
      if (result.remainingCount === 0 && result.deletedCount > 0) {
        toast.success(
          t("settings.archived.purgeDeleted.successToast", { deleted: result.deletedCount }),
        );
      } else if (result.deletedCount > 0 && result.remainingCount > 0) {
        toast.info(
          t("settings.archived.purgeDeleted.partialToast", {
            deleted: result.deletedCount,
            remaining: result.remainingCount,
          }),
        );
      } else if (result.remainingCount > 0) {
        toast.info(
          t("settings.archived.purgeDeleted.noneDeletedToast", {
            remaining: result.remainingCount,
          }),
        );
      }
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : t("settings.archived.purgeDeleted.errorToast"),
      );
    } finally {
      setPurgingDeleted(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.archived.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.archived.subtitle")}</p>
      </header>

      {!isDesktop ? (
        <Empty className="rounded-xl border border-dashed border-border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Archive />
            </EmptyMedia>
            <EmptyTitle>{t("settings.archived.desktopOnlyTitle")}</EmptyTitle>
            <EmptyDescription>{t("settings.archived.desktopOnlyDesc")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : archivedQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("settings.archived.loading")}
        </p>
      ) : archivedQuery.isError ? (
        <Card className="rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
          <CardContent className="flex items-center justify-between gap-4 py-6">
            <p role="alert" className="m-0 text-sm text-destructive">
              {archivedQuery.error instanceof Error
                ? archivedQuery.error.message
                : t("settings.archived.loadError")}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void archivedQuery.refetch()}
            >
              {t("common.retry")}
            </Button>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Empty className="rounded-xl border border-dashed border-border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Archive />
            </EmptyMedia>
            <EmptyTitle>{t("settings.archived.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("settings.archived.emptyDesc")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("settings.archived.searchPlaceholder")}
              aria-label={t("settings.archived.searchAria")}
              className="h-8 bg-surface-elevated/60 pl-8 text-xs"
            />
          </div>

          {filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("settings.archived.noMatch")}
            </p>
          ) : (
            <Card className="gap-0 overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
              <CardContent className="divide-y divide-border/60 px-0">
                {filtered.map((item) => {
                  const key = `${item.presetId}:${item.sessionId}`;
                  const busy = busyKey === key;
                  const projectLabel = sessionProjectLabel(item.cwd);
                  return (
                    <Item key={key} className="gap-4 rounded-none border-0 px-4 py-3">
                      <ItemContent className="min-w-0">
                        <ItemTitle className="truncate">{sessionTitle(item)}</ItemTitle>
                        <ItemDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <span className="inline-flex items-center gap-1">
                            <AgentIcon presetId={item.presetId} className="size-3.5" />
                            {presetLabel(item.presetId)}
                          </span>
                          <span className="inline-flex items-center gap-1" title={item.cwd}>
                            <Folder aria-hidden="true" className="size-3" />
                            {projectLabel}
                          </span>
                          <span>
                            {t("settings.archived.archivedAt", {
                              time: formatArchivedAt(item.archivedAt),
                            })}
                          </span>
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
                          {t("settings.archived.restore")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-destructive"
                          aria-label={t("settings.archived.deleteAria", {
                            title: sessionTitle(item),
                          })}
                          title={t("settings.archived.deleteTitle")}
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

      <SettingsGroup title={t("settings.archived.group.localStorage")}>
        {isDesktop && (
          <SettingRow
            title={
              <span className="inline-flex items-center gap-1.5">
                <Trash2 aria-hidden="true" className="size-3.5 text-muted-foreground" />
                {t("settings.archived.purgeDeleted.title")}
              </span>
            }
            description={
              deletedItems.length > 0
                ? t("settings.archived.purgeDeleted.descWithCount", { count: deletedItems.length })
                : t("settings.archived.purgeDeleted.descEmpty")
            }
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={
                deletedItems.length > 0 ? "text-destructive hover:text-destructive" : undefined
              }
              disabled={purgingDeleted || deletedQuery.isPending || deletedItems.length === 0}
              onClick={() => setPurgeConfirmOpen(true)}
            >
              {purgingDeleted ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  {t("settings.archived.purgeDeleted.running")}
                </>
              ) : deletedItems.length > 0 ? (
                t("settings.archived.purgeDeleted.action", { count: deletedItems.length })
              ) : (
                t("settings.archived.purgeDeleted.emptyAction")
              )}
            </Button>
          </SettingRow>
        )}
        <SettingRow
          title={
            <span className="inline-flex items-center gap-1.5">
              <HardDrive aria-hidden="true" className="size-3.5 text-muted-foreground" />
              {t("settings.archived.localStorage.title")}
            </span>
          }
          description={t("settings.archived.localStorage.description")}
        >
          <span className="font-mono text-[11px] text-muted-foreground">
            ~/Library/Application Support/SoloLab
          </span>
        </SettingRow>
      </SettingsGroup>

      <AlertDialog open={purgeConfirmOpen} onOpenChange={setPurgeConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("settings.archived.purgeDeleted.confirmTitle", { count: deletedItems.length })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.archived.purgeDeleted.confirmDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                void handlePurgeDeleted();
              }}
            >
              {t("settings.archived.purgeDeleted.confirmAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.archived.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.archived.deleteConfirmDesc", {
                title: deleteTarget ? sessionTitle(deleteTarget) : "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget) void handleDelete(deleteTarget);
              }}
            >
              {t("settings.archived.deleteTitle")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
