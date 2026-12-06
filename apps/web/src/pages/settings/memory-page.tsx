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
import { desktop, isDesktop } from "../../lib/platform.ts";
import { isImeKey } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

type FilterMode = "all" | "pinned" | "unpinned";

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatUpdatedAt(iso: string): string {
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? dateFormatter.format(new Date(ts)) : iso;
}

export function MemoryPage() {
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
        if (active) setLoadError(reason instanceof Error ? reason.message : "无法读取个人记忆");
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
  }, [reload]);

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
      toast.success(enabled ? "已启用个人记忆" : "已暂停个人记忆");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "保存记忆开关失败");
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
      toast.success("已添加个人记忆");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "添加记忆失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePinned(item: MemoryItem) {
    if (!item.pinned && pinnedLimitReached) {
      toast.error(`常驻记忆最多 ${MAX_PINNED_MEMORIES} 条，请先取消一条。`);
      return;
    }
    try {
      await desktop().memories.update(item.id, { pinned: !item.pinned });
      await reload();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "切换常驻状态失败");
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
      toast.success("记忆已更新");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "更新记忆失败");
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
      toast.success("已恢复该条记忆");
    } catch {
      if (backup.pinned) {
        try {
          await desktop().memories.create({
            content: backup.content,
            pinned: false,
            source: backup.source,
          });
          await reload();
          toast.info("常驻记忆已满，已按「按需检索」恢复该条记忆");
          return;
        } catch (fallbackErr) {
          toast.error(fallbackErr instanceof Error ? fallbackErr.message : "恢复记忆失败");
          return;
        }
      }
      toast.error("恢复记忆失败，请手动重新添加");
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
      toast("已删除 1 条记忆", {
        duration: 6000,
        action: {
          label: "撤销",
          onClick: () => void restoreDeletedMemory(backup),
        },
      });
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "删除记忆失败");
    }
  }

  async function handleClearAll() {
    try {
      await desktop().memories.clear();
      setConfirmClearOpen(false);
      setEditingId(null);
      setEditingText("");
      await reload();
      toast.success("已清空全部个人记忆");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "清空记忆失败");
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">记忆</h1>
        <p className="m-0 text-sm text-muted-foreground">
          跨所有项目、对话和 ACP Agent 共享你的使用习惯与个人偏好。
        </p>
      </header>

      {!isDesktop ? (
        <p className="m-0 text-sm text-muted-foreground">请在 Mac App 中管理个人记忆。</p>
      ) : loading ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          正在读取个人记忆…
        </p>
      ) : loadError && items.length === 0 ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {loadError}
        </p>
      ) : (
        <>
          <SettingsGroup title="工作方式">
            <SettingRow
              title="启用个人记忆"
              description="开启后，常驻记忆会自动带入新对话，Agent 也能通过 sololab_memory 记录与检索你的偏好。"
            >
              <Switch
                aria-label="启用个人记忆"
                checked={settings.enabled}
                onCheckedChange={(checked) => void handleToggleEnabled(checked)}
              />
            </SettingRow>
            {!settings.enabled && (
              <div className="py-2.5 text-xs text-amber-600 dark:text-amber-400">
                个人记忆已暂停：以下条目仍保留在本机，重新开启后将恢复自动注入与检索。
              </div>
            )}
          </SettingsGroup>

          <section
            aria-label="添加记忆"
            className={`flex flex-col gap-4 transition-opacity ${settings.enabled ? "" : "opacity-65"}`}
          >
            <h2 className="m-0 text-base font-medium">添加记忆</h2>
            <Card className="gap-0 border border-border bg-muted py-0 ring-0">
              <CardContent className="flex flex-col gap-3 py-4">
                <Textarea
                  aria-label="记忆内容"
                  placeholder="例如：回答尽量简短直接，代码注释用中文；包管理优先用 pnpm；修改前先说明影响范围。"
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
                      aria-label="设为常驻记忆"
                      disabled={pinnedLimitReached}
                      checked={effectiveDraftPinned}
                      onCheckedChange={setDraftPinned}
                    />
                    <span>
                      {pinnedLimitReached
                        ? `常驻记忆已满（${pinnedCount}/${MAX_PINNED_MEMORIES}），新增将设为按需检索`
                        : `设为常驻记忆（每次新对话自动带入，当前 ${pinnedCount}/${MAX_PINNED_MEMORIES}）`}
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
                      {submitting ? "保存中…" : "添加记忆 ⌘↵"}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </section>

          <section
            aria-label="已保存的记忆"
            className={`flex flex-col gap-4 transition-opacity ${settings.enabled ? "" : "opacity-65"}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-base font-medium">
                已保存的记忆
                <span className="ml-2 text-sm font-normal text-muted-foreground tabular-nums">
                  {items.length} 条
                </span>
              </h2>
              {items.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmClearOpen(true)}
                >
                  清空全部
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-48 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  aria-label="搜索记忆"
                  placeholder="搜索已保存的记忆…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="pl-8"
                />
              </div>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label="筛选记忆"
                value={filter}
                onValueChange={(next) => {
                  if (next) setFilter(next as FilterMode);
                }}
              >
                <ToggleGroupItem value="all">全部</ToggleGroupItem>
                <ToggleGroupItem value="pinned">常驻</ToggleGroupItem>
                <ToggleGroupItem value="unpinned">按需检索</ToggleGroupItem>
              </ToggleGroup>
            </div>

            <Card className="gap-0 border border-border bg-muted py-0 ring-0">
              <CardContent className="divide-y divide-border">
                {filteredItems.length === 0 ? (
                  <Empty className="py-10">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Brain aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>
                        {items.length === 0 ? "还没有个人记忆" : "没有匹配的记忆"}
                      </EmptyTitle>
                      <EmptyDescription>
                        {items.length === 0
                          ? "你可以在上方手动添加习惯，或在聊天里直接告诉 Agent「记住……」"
                          : "试试换个关键词，或切换筛选条件。"}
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
                        className="items-start gap-4 rounded-none border-0 px-0 py-3"
                      >
                        <ItemContent className="min-w-0 flex-1 gap-2">
                          {isEditing ? (
                            <div className="flex flex-col gap-2">
                              <Textarea
                                aria-label="编辑记忆内容"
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
                                  {editingText.length}/{MAX_MEMORY_CONTENT_LENGTH} · ⌘↵ 保存 · Esc
                                  取消编辑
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
                                    取消
                                  </Button>
                                  <Button
                                    type="button"
                                    size="xs"
                                    disabled={!canSaveEdit}
                                    onClick={() => void handleSaveEdit(item)}
                                  >
                                    <Check aria-hidden="true" className="size-3.5" />
                                    保存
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
                              {item.pinned ? "常驻" : "按需检索"}
                            </Badge>
                            <span>{item.source === "agent" ? "Agent 记录" : "手动添加"}</span>
                            <span>·</span>
                            <span>更新于 {formatUpdatedAt(item.updatedAt)}</span>
                          </ItemDescription>
                        </ItemContent>
                        {!isEditing && (
                          <ItemActions className="shrink-0 gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              disabled={pinDisabled}
                              aria-label={item.pinned ? "取消常驻" : "设为常驻"}
                              title={
                                pinDisabled
                                  ? `常驻记忆已达上限（${MAX_PINNED_MEMORIES} 条），请先取消一条`
                                  : item.pinned
                                    ? "取消常驻（改为按需检索）"
                                    : "设为常驻"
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
                              aria-label="编辑记忆"
                              title="编辑"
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
                              aria-label="删除记忆"
                              title="删除"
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
            <AlertDialogTitle>清空全部个人记忆？</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除已保存的 {items.length} 条记忆，清空后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void handleClearAll()}
            >
              清空全部
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
