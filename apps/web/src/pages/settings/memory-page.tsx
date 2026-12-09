import {
  MAX_MEMORY_CONTENT_LENGTH,
  MAX_PINNED_MEMORIES,
  type MemoryItem,
  type MemorySettings,
} from "@sololab/desktop/api";
import { Brain, Check, Pencil, Pin, PinOff, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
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
import { Badge } from "../../components/ui/badge.tsx";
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
import { Switch } from "../../components/ui/switch.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { formatLocaleDate, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { isImeKey } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

type FilterMode = "all" | "pinned" | "unpinned";

export function MemoryPage() {
  const { t, locale } = useT();
  const formatUpdatedAt = useCallback(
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
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [settings, setSettings] = useState<MemorySettings>({ enabled: true });
  const [loading, setLoading] = useState(isDesktop);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState("");
  const [draftPinned, setDraftPinned] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const reload = useCallback(async () => {
    if (!isDesktop) return;
    const [nextItems, nextSettings] = await Promise.all([
      desktop().memories.list(),
      desktop().memories.settings(),
    ]);
    setItems(nextItems);
    setSettings(nextSettings);
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void reload()
      .catch((reason) => {
        if (active)
          setLoadError(reason instanceof Error ? reason.message : t("settings.memory.loadError"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const unsubscribe = desktop().memories.onEvent(() => {
      void reload().catch(() => {});
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [reload, t]);

  const pinnedCount = useMemo(() => items.filter((item) => item.pinned).length, [items]);
  const pinnedLimitReached = pinnedCount >= MAX_PINNED_MEMORIES;
  const effectiveDraftPinned = draftPinned && !pinnedLimitReached;

  const filteredItems = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      if (filter === "pinned" && !item.pinned) return false;
      if (filter === "unpinned" && item.pinned) return false;
      if (terms.length === 0) return true;
      const lower = item.content.toLowerCase();
      return terms.every((term) => lower.includes(term));
    });
  }, [items, query, filter]);

  async function handleToggleEnabled(enabled: boolean) {
    try {
      const saved = await desktop().memories.saveSettings({ enabled });
      setSettings(saved);
      toast.success(enabled ? t("settings.memory.enabledToast") : t("settings.memory.pausedToast"));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.memory.toggleError"));
    }
  }

  async function handleAdd() {
    const trimmed = draft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await desktop().memories.create({
        content: trimmed,
        pinned: effectiveDraftPinned,
        source: "user",
      });
      setDraft("");
      await reload();
      toast.success(t("settings.memory.addedToast"));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.memory.addError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePinned(item: MemoryItem) {
    if (!item.pinned && pinnedLimitReached) {
      toast.error(t("settings.memory.pinnedLimitError", { max: MAX_PINNED_MEMORIES }));
      return;
    }
    try {
      await desktop().memories.update(item.id, { pinned: !item.pinned });
      await reload();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.memory.pinToggleError"));
    }
  }

  async function handleSaveEdit(item: MemoryItem) {
    const trimmed = editingText.trim();
    if (!trimmed || trimmed === item.content) return;
    try {
      await desktop().memories.update(item.id, { content: trimmed });
      setEditingId(null);
      setEditingText("");
      await reload();
      toast.success(t("settings.memory.updatedToast"));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.memory.updateError"));
    }
  }

  async function restoreDeletedMemory(backup: {
    content: string;
    pinned: boolean;
    source: MemoryItem["source"];
  }) {
    try {
      await desktop().memories.create(backup);
      await reload();
      toast.success(t("settings.memory.restoredToast"));
    } catch {
      if (backup.pinned) {
        try {
          await desktop().memories.create({
            content: backup.content,
            pinned: false,
            source: backup.source,
          });
          await reload();
          toast.info(t("settings.memory.restoredUnpinnedToast"));
          return;
        } catch (fallbackErr) {
          toast.error(
            fallbackErr instanceof Error ? fallbackErr.message : t("settings.memory.restoreError"),
          );
          return;
        }
      }
      toast.error(t("settings.memory.restoreManualError"));
    }
  }

  async function handleRemove(item: MemoryItem) {
    const backup = {
      content: item.content,
      pinned: item.pinned,
      source: item.source,
    };
    try {
      await desktop().memories.remove(item.id);
      if (editingId === item.id) {
        setEditingId(null);
        setEditingText("");
      }
      await reload();
      toast(t("settings.memory.deletedToast"), {
        duration: 6000,
        action: {
          label: t("settings.memory.undo"),
          onClick: () => void restoreDeletedMemory(backup),
        },
      });
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.memory.deleteError"));
    }
  }

  async function handleClearAll() {
    try {
      await desktop().memories.clear();
      setConfirmClearOpen(false);
      setEditingId(null);
      setEditingText("");
      await reload();
      toast.success(t("settings.memory.clearedToast"));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("settings.memory.clearError"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.memory.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.memory.subtitle")}</p>
      </header>

      {!isDesktop ? (
        <p className="m-0 text-sm text-muted-foreground">{t("settings.memory.desktopOnly")}</p>
      ) : loading ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t("settings.memory.loading")}
        </p>
      ) : loadError && items.length === 0 ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {loadError}
        </p>
      ) : (
        <>
          <SettingsGroup title={t("settings.memory.group.behavior")}>
            <SettingRow
              title={t("settings.memory.enable.title")}
              description={t("settings.memory.enable.description")}
            >
              <Switch
                aria-label={t("settings.memory.enable.title")}
                checked={settings.enabled}
                onCheckedChange={(checked) => void handleToggleEnabled(checked)}
              />
            </SettingRow>
            {!settings.enabled && (
              <div className="px-4 py-2.5 text-xs text-amber-600 dark:text-amber-400">
                {t("settings.memory.pausedNotice")}
              </div>
            )}
          </SettingsGroup>

          <section
            aria-label={t("settings.memory.addSection")}
            className={`flex flex-col gap-2 transition-opacity ${settings.enabled ? "" : "opacity-65"}`}
          >
            <h2 className="m-0 px-0.5 text-xs font-semibold text-muted-foreground">
              {t("settings.memory.addSection")}
            </h2>
            <Card className="gap-0 rounded-xl border border-border bg-background py-0 shadow-none ring-0">
              <CardContent className="flex flex-col gap-3 px-4 py-3.5">
                <Textarea
                  aria-label={t("settings.memory.contentAria")}
                  placeholder={t("settings.memory.placeholder")}
                  rows={3}
                  maxLength={MAX_MEMORY_CONTENT_LENGTH}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (isImeKey(event.nativeEvent)) return;
                    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                      event.preventDefault();
                      void handleAdd();
                    }
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label
                    htmlFor="memory-draft-pinned"
                    className={`flex items-center gap-2 text-sm text-muted-foreground ${
                      pinnedLimitReached ? "cursor-not-allowed opacity-70" : "cursor-pointer"
                    }`}
                  >
                    <Switch
                      id="memory-draft-pinned"
                      aria-label={t("settings.memory.pinDraftAria")}
                      disabled={pinnedLimitReached}
                      checked={effectiveDraftPinned}
                      onCheckedChange={setDraftPinned}
                    />
                    <span>
                      {pinnedLimitReached
                        ? t("settings.memory.pinDraftFull", {
                            count: pinnedCount,
                            max: MAX_PINNED_MEMORIES,
                          })
                        : t("settings.memory.pinDraftNormal", {
                            count: pinnedCount,
                            max: MAX_PINNED_MEMORIES,
                          })}
                    </span>
                  </label>
                  <div className="ml-auto flex items-center gap-3">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {draft.length}/{MAX_MEMORY_CONTENT_LENGTH}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      disabled={submitting || !draft.trim()}
                      onClick={() => void handleAdd()}
                    >
                      {submitting ? t("common.saving") : t("settings.memory.addButton")}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </section>

          <section
            aria-label={t("settings.memory.savedSection")}
            className={`flex flex-col gap-3 transition-opacity ${settings.enabled ? "" : "opacity-65"}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
              <h2 className="m-0 text-xs font-semibold text-muted-foreground">
                {t("settings.memory.savedSection")}
                <span className="ml-2 font-mono text-[11px] font-normal text-muted-foreground tabular-nums">
                  {t("settings.memory.countLabel", { count: items.length })}
                </span>
              </h2>
              {items.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => setConfirmClearOpen(true)}
                >
                  {t("settings.memory.clearAll")}
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-48 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  aria-label={t("settings.memory.searchAria")}
                  placeholder={t("settings.memory.searchPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="h-8 bg-surface-elevated/60 pl-8 text-xs"
                />
              </div>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label={t("settings.memory.filterAria")}
                value={filter}
                onValueChange={(next) => {
                  if (next) setFilter(next as FilterMode);
                }}
              >
                <ToggleGroupItem value="all" className="h-8 px-2.5 text-xs">
                  {t("settings.memory.filter.all")}
                </ToggleGroupItem>
                <ToggleGroupItem value="pinned" className="h-8 px-2.5 text-xs">
                  {t("settings.memory.filter.pinned")}
                </ToggleGroupItem>
                <ToggleGroupItem value="unpinned" className="h-8 px-2.5 text-xs">
                  {t("settings.memory.filter.unpinned")}
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <Card className="gap-0 overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
              <CardContent className="divide-y divide-border/60 px-0">
                {filteredItems.length === 0 ? (
                  <Empty className="py-10">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Brain aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>
                        {items.length === 0
                          ? t("settings.memory.emptyTitle")
                          : t("settings.memory.noMatchTitle")}
                      </EmptyTitle>
                      <EmptyDescription>
                        {items.length === 0
                          ? t("settings.memory.emptyDesc")
                          : t("settings.memory.noMatchDesc")}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  filteredItems.map((item) => {
                    const isEditing = editingId === item.id;
                    const editTrimmed = editingText.trim();
                    const canSaveEdit = Boolean(editTrimmed) && editTrimmed !== item.content;
                    const pinDisabled = !item.pinned && pinnedLimitReached;
                    return (
                      <Item
                        key={item.id}
                        className="items-start gap-4 rounded-none border-0 px-4 py-3"
                      >
                        <ItemContent className="min-w-0 flex-1 gap-2">
                          {isEditing ? (
                            <div className="flex flex-col gap-2">
                              <Textarea
                                aria-label={t("settings.memory.editAria")}
                                rows={3}
                                maxLength={MAX_MEMORY_CONTENT_LENGTH}
                                value={editingText}
                                onChange={(event) => setEditingText(event.target.value)}
                                onKeyDown={(event) => {
                                  if (isImeKey(event.nativeEvent)) return;
                                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                                    event.preventDefault();
                                    void handleSaveEdit(item);
                                  } else if (event.key === "Escape") {
                                    // 仅退出内联编辑，阻止冒泡以免一起关掉外层设置弹窗。
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setEditingId(null);
                                    setEditingText("");
                                  }
                                }}
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {t("settings.memory.editShortcutHint", {
                                    len: editingText.length,
                                    max: MAX_MEMORY_CONTENT_LENGTH,
                                  })}
                                </span>
                                <div className="flex items-center gap-2">
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="ghost"
                                    onClick={() => {
                                      setEditingId(null);
                                      setEditingText("");
                                    }}
                                  >
                                    <X aria-hidden="true" className="size-3.5" />
                                    {t("common.cancel")}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="xs"
                                    disabled={!canSaveEdit}
                                    onClick={() => void handleSaveEdit(item)}
                                  >
                                    <Check aria-hidden="true" className="size-3.5" />
                                    {t("common.save")}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <ItemTitle
                              data-selectable
                              className="line-clamp-none font-normal whitespace-pre-wrap"
                            >
                              {item.content}
                            </ItemTitle>
                          )}
                          <ItemDescription className="flex flex-wrap items-center gap-2 text-xs">
                            <Badge variant={item.pinned ? "secondary" : "outline"}>
                              {item.pinned
                                ? t("settings.memory.filter.pinned")
                                : t("settings.memory.filter.unpinned")}
                            </Badge>
                            <span>
                              {item.source === "agent"
                                ? t("settings.memory.source.agent")
                                : t("settings.memory.source.user")}
                            </span>
                            <span>·</span>
                            <span>
                              {t("settings.memory.updatedAt", {
                                time: formatUpdatedAt(item.updatedAt),
                              })}
                            </span>
                          </ItemDescription>
                        </ItemContent>
                        {!isEditing && (
                          <ItemActions className="shrink-0 gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              disabled={pinDisabled}
                              aria-label={
                                item.pinned
                                  ? t("settings.memory.unpinAria")
                                  : t("settings.memory.pinAria")
                              }
                              title={
                                pinDisabled
                                  ? t("settings.memory.pinLimitTitle", {
                                      max: MAX_PINNED_MEMORIES,
                                    })
                                  : item.pinned
                                    ? t("settings.memory.unpinTitle")
                                    : t("settings.memory.pinAria")
                              }
                              onClick={() => void handleTogglePinned(item)}
                            >
                              {item.pinned ? (
                                <PinOff aria-hidden="true" className="size-3.5" />
                              ) : (
                                <Pin aria-hidden="true" className="size-3.5" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={t("settings.memory.editBtnAria")}
                              title={t("common.edit")}
                              onClick={() => {
                                setEditingId(item.id);
                                setEditingText(item.content);
                              }}
                            >
                              <Pencil aria-hidden="true" className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              className="text-muted-foreground hover:text-destructive"
                              aria-label={t("settings.memory.deleteBtnAria")}
                              title={t("common.delete")}
                              onClick={() => void handleRemove(item)}
                            >
                              <Trash2 aria-hidden="true" className="size-3.5" />
                            </Button>
                          </ItemActions>
                        )}
                      </Item>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </section>
        </>
      )}

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.memory.clearDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.memory.clearDialog.description", { count: items.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void handleClearAll()}
            >
              {t("settings.memory.clearAll")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
