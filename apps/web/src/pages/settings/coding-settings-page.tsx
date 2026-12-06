import type { AgentConfigSnapshot, AgentPresetId, AgentProbeResult } from "@sololab/desktop/api";
import { Check, Copy, EllipsisVertical, RefreshCw, Star, Terminal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentIcon } from "../../components/provider-icon.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip.tsx";
import { splitCommandLine } from "../../lib/coding/launch-config.ts";
import { connectAgent, refreshAgentStatus } from "../../lib/coding/use-agent.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { useSettingsUnsavedGuard } from "./settings-layout.tsx";

export const ADAPTED_AGENT_PRESET_IDS: readonly AgentPresetId[] = ["agy", "grok", "pi"];
const ADAPTED_PRESET_SET = new Set<AgentPresetId>(ADAPTED_AGENT_PRESET_IDS);

export function isAdaptedAgentPreset(id: AgentPresetId): boolean {
  return ADAPTED_PRESET_SET.has(id);
}

function normalizeAdaptedSelection(
  rawEnabled: readonly AgentPresetId[] | undefined,
  rawActive: AgentPresetId | undefined,
): { enabledPresetIds: AgentPresetId[]; activePresetId: AgentPresetId } {
  const filtered = (rawEnabled ?? []).filter(isAdaptedAgentPreset);
  const enabledPresetIds: AgentPresetId[] = filtered.length > 0 ? filtered : ["agy"];
  const activePresetId =
    rawActive && isAdaptedAgentPreset(rawActive) && enabledPresetIds.includes(rawActive)
      ? rawActive
      : (enabledPresetIds[0] ?? "agy");
  return { enabledPresetIds, activePresetId };
}

const INSTALL_COMMANDS: Partial<Record<AgentPresetId, string>> = {
  agy: "curl -fsSL https://antigravity.google/install.sh | bash",
  grok: "curl -fsSL https://x.ai/cli/install.sh | bash",
  pi: "curl -fsSL https://pi.dev/install.sh | sh",
};

function formatProbeVersion(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/v?(\d+\.\d+\.\d+(?:-[\w.]+)?)/i);
  return match ? `v${match[1]}` : trimmed;
}

let cachedSnapshot: AgentConfigSnapshot | undefined;
let cachedProbes: Partial<Record<AgentPresetId, AgentProbeResult>> = {};

export function formatArgsInput(args: string[]): string {
  return args.map((arg) => (/\s/.test(arg) ? JSON.stringify(arg) : arg)).join(" ");
}

export function parseArgsInput(text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? splitCommandLine(trimmed) : [];
}

export function buildAgentConfigInput(input: {
  presetId: AgentPresetId;
  enabledPresetIds?: AgentPresetId[];
  customCommand: string;
  customArgs: string;
  customLoginCommand: string;
}): {
  activePresetId: AgentPresetId;
  enabledPresetIds: AgentPresetId[];
  custom: { command: string; args: string[]; loginCommand?: string };
} {
  const command = input.customCommand.trim();
  const args = parseArgsInput(input.customArgs);
  const loginCommand = input.customLoginCommand.trim();
  const baseEnabled = input.enabledPresetIds?.length
    ? [...input.enabledPresetIds]
    : [input.presetId];
  const enabledPresetIds = baseEnabled.includes(input.presetId)
    ? baseEnabled
    : [input.presetId, ...baseEnabled];
  return {
    activePresetId: input.presetId,
    enabledPresetIds,
    custom: {
      command,
      args,
      ...(loginCommand ? { loginCommand } : {}),
    },
  };
}

export function CodingEditorSettingsPage() {
  const [snapshot, setSnapshot] = useState<AgentConfigSnapshot | undefined>(() => cachedSnapshot);
  const [presetId, setPresetId] = useState<AgentPresetId>(
    () =>
      normalizeAdaptedSelection(
        cachedSnapshot?.config.enabledPresetIds,
        cachedSnapshot?.config.activePresetId,
      ).activePresetId,
  );
  const [enabledPresetIds, setEnabledPresetIds] = useState<AgentPresetId[]>(
    () =>
      normalizeAdaptedSelection(
        cachedSnapshot?.config.enabledPresetIds,
        cachedSnapshot?.config.activePresetId,
      ).enabledPresetIds,
  );
  const [probes, setProbes] = useState<Partial<Record<AgentPresetId, AgentProbeResult>>>(
    () => cachedProbes,
  );
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const busy = useRef(false);

  const copyCommand = (key: string, value: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopiedId(key);
        toast.success("已复制命令到剪贴板");
        setTimeout(() => {
          setCopiedId((current) => (current === key ? null : current));
        }, 1500);
      })
      .catch(() => {
        toast.error("复制命令失败，请检查剪贴板权限");
      });
  };

  const probeAll = useCallback(async (presetIds: readonly AgentPresetId[], notify = false) => {
    if (!isDesktop) return {};
    setProbing(true);
    try {
      const results = await Promise.allSettled(
        presetIds.map((id) => desktop().agent.probeAgent(id)),
      );
      const next: Partial<Record<AgentPresetId, AgentProbeResult>> = {};
      results.forEach((outcome, index) => {
        const id = presetIds[index];
        if (id && outcome.status === "fulfilled") {
          next[id] = outcome.value;
        }
      });
      cachedProbes = { ...cachedProbes, ...next };
      setProbes((prev) => ({ ...prev, ...next }));
      if (notify) toast.success("已完成本机 CLI 检测");
      return next;
    } finally {
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void (async () => {
      try {
        const loaded = await desktop().agent.getConfig();
        if (!active) return;
        cachedSnapshot = loaded;
        const visibleIds = loaded.presets
          .filter((entry) => isAdaptedAgentPreset(entry.id))
          .map((entry) => entry.id);
        // 首次打开尚未探测过时，等首轮 probeAll 完成后再一次性渲染卡片，避免「未安装/检测中」闪烁。
        if (Object.keys(cachedProbes).length === 0) {
          await probeAll(visibleIds);
          if (!active) return;
        } else {
          void probeAll(visibleIds);
        }
        const normalized = normalizeAdaptedSelection(
          loaded.config.enabledPresetIds,
          loaded.config.activePresetId,
        );
        setSnapshot(loaded);
        setPresetId(normalized.activePresetId);
        setEnabledPresetIds(normalized.enabledPresetIds);
      } catch {
        if (active) setLoadError("无法读取 ACP Agent 配置。");
      }
    })();
    return () => {
      active = false;
    };
  }, [probeAll]);

  const savedSelection = useMemo(
    () =>
      normalizeAdaptedSelection(snapshot?.config.enabledPresetIds, snapshot?.config.activePresetId),
    [snapshot],
  );

  const visiblePresets = useMemo(
    () => (snapshot ? snapshot.presets.filter((entry) => isAdaptedAgentPreset(entry.id)) : []),
    [snapshot],
  );

  const pendingChangeCount = useMemo(() => {
    if (!snapshot) return 0;
    let count = 0;
    const savedSet = new Set(savedSelection.enabledPresetIds);
    const draftSet = new Set(enabledPresetIds);
    for (const entry of visiblePresets) {
      if (savedSet.has(entry.id) !== draftSet.has(entry.id)) {
        count += 1;
      }
    }
    if (presetId !== savedSelection.activePresetId) {
      count += 1;
    }
    return count;
  }, [enabledPresetIds, presetId, savedSelection, snapshot, visiblePresets]);

  useSettingsUnsavedGuard(
    pendingChangeCount > 0,
    "ACP Agent 变更尚未应用，离开后改动将丢失，确定放弃吗？",
  );

  const togglePreset = (targetId: AgentPresetId, checked: boolean) => {
    setEnabledPresetIds((prev) => {
      if (checked) {
        return prev.includes(targetId) ? prev : [...prev, targetId];
      }
      if (prev.length <= 1) return prev;
      const next = prev.filter((id) => id !== targetId);
      if (targetId === presetId && next[0]) {
        setPresetId(next[0]);
      }
      return next;
    });
  };

  const resetDraft = () => {
    setEnabledPresetIds(savedSelection.enabledPresetIds);
    setPresetId(savedSelection.activePresetId);
  };

  const installedCount = visiblePresets.filter((entry) => probes[entry.id]?.installed).length;

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!snapshot || busy.current || pendingChangeCount === 0) return;
        busy.current = true;
        setSaving(true);
        try {
          const payload = buildAgentConfigInput({
            presetId,
            enabledPresetIds,
            customCommand: snapshot.config.custom.command,
            customArgs: formatArgsInput(snapshot.config.custom.args),
            customLoginCommand: snapshot.config.custom.loginCommand ?? "",
          });
          const saved = await desktop().agent.saveConfig(payload);
          cachedSnapshot = saved;
          const savedVisibleIds = saved.presets
            .filter((entry) => isAdaptedAgentPreset(entry.id))
            .map((entry) => entry.id);
          const normalized = normalizeAdaptedSelection(
            saved.config.enabledPresetIds,
            saved.config.activePresetId,
          );
          setSnapshot(saved);
          setPresetId(normalized.activePresetId);
          setEnabledPresetIds(normalized.enabledPresetIds);
          await probeAll(savedVisibleIds);
          await connectAgent({ forceReconnect: true }).catch(() => {});
          await refreshAgentStatus().catch(() => {});
          const names = saved.enabledPresets.map((item) => item.name).join("、");
          toast.success(`已应用 ACP Agent 配置（默认：${saved.activePreset.name}）`, {
            description: `已启用：${names}`,
          });
        } catch (reason) {
          toast.error(reason instanceof Error ? reason.message : "保存配置失败，请重试。");
        } finally {
          busy.current = false;
          setSaving(false);
        }
      }}
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="m-0 text-2xl font-semibold">ACP Agent</h1>
          <p className="m-0 text-sm text-muted-foreground">
            管理受支持的本机官方 ACP CLI，启用后可在 Coding 工作台汇总会话并随时切换。SoloLab
            只拉起本机命令，不触碰任何登录凭据。
          </p>
        </div>
        {isDesktop && snapshot && (
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-xs text-muted-foreground">
              已启用 {enabledPresetIds.length} · 已安装 {installedCount}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={probing}
              onClick={() =>
                void probeAll(
                  visiblePresets.map((entry) => entry.id),
                  true,
                )
              }
            >
              <RefreshCw aria-hidden="true" className={probing ? "animate-spin" : undefined} />
              重新检测
            </Button>
          </div>
        )}
      </header>

      {!isDesktop ? (
        <p className="text-sm text-muted-foreground">请在 Mac App 中配置 ACP Agent。</p>
      ) : !snapshot ? (
        <p role="status" className="text-sm text-muted-foreground">
          {loadError || "正在读取设置…"}
        </p>
      ) : (
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {visiblePresets.map((entry) => {
              const enabled = enabledPresetIds.includes(entry.id);
              const wasEnabled = savedSelection.enabledPresetIds.includes(entry.id);
              const isDefault = presetId === entry.id;
              const wasDefault = savedSelection.activePresetId === entry.id;
              const probe = probes[entry.id];
              const hasProbe = probe !== undefined;
              const installed = Boolean(probe?.installed);
              const isOnlyEnabled = enabled && enabledPresetIds.length === 1;
              const cmdText = [entry.command, ...entry.args].filter(Boolean).join(" ");
              const loginCmd = entry.loginCommand;
              const installCmd = INSTALL_COMMANDS[entry.id];
              const formattedVersion = formatProbeVersion(probe?.version);
              const versionLabel = !hasProbe
                ? "检测中…"
                : installed
                  ? (formattedVersion ?? "已安装")
                  : "未安装";

              const pendingReason =
                !wasEnabled && enabled
                  ? "待应用 · 将启用"
                  : wasEnabled && !enabled
                    ? "待应用 · 将停用"
                    : !wasDefault && isDefault
                      ? "待应用 · 将设为默认"
                      : null;

              const statusText =
                pendingReason ??
                (!hasProbe
                  ? enabled
                    ? "已启用"
                    : "检测中…"
                  : enabled
                    ? installed
                      ? "已启用"
                      : "已启用 · 未安装"
                    : installed
                      ? "已安装 · 未启用"
                      : "未安装");

              const statusTextClass = pendingReason
                ? "text-amber-600 dark:text-amber-400"
                : !hasProbe
                  ? "text-muted-foreground"
                  : enabled
                    ? installed
                      ? "text-green-600 dark:text-green-400"
                      : "text-amber-600 dark:text-amber-400"
                    : "text-muted-foreground";

              const switchControl = (
                <Switch
                  aria-label={`启用 ${entry.name}`}
                  checked={enabled}
                  disabled={isOnlyEnabled}
                  onCheckedChange={(checked) => togglePreset(entry.id, checked)}
                />
              );

              return (
                <Card
                  key={entry.id}
                  className={`gap-0 py-0 ring-0 transition-colors ${
                    pendingReason
                      ? "border-amber-500/45 bg-muted/80"
                      : enabled
                        ? "border-foreground/20 bg-muted/80"
                        : "border-border bg-muted/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <AgentIcon presetId={entry.id} className="size-4 shrink-0" />
                      <span className="truncate text-sm font-medium">{entry.name}</span>
                      {isDefault && (
                        <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
                          默认
                        </Badge>
                      )}
                      {enabled && !isDefault && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-5.5 shrink-0 gap-1 px-1.5 text-[11px]"
                          onClick={() => setPresetId(entry.id)}
                        >
                          <Star aria-hidden="true" className="size-3" />
                          设为默认
                        </Button>
                      )}
                    </div>
                    {isOnlyEnabled ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">{switchControl}</span>
                        </TooltipTrigger>
                        <TooltipContent>至少保留 1 个已启用的 ACP Agent</TooltipContent>
                      </Tooltip>
                    ) : (
                      switchControl
                    )}
                  </div>

                  <CardContent className="flex flex-col divide-y divide-border/60 p-0">
                    <div className="flex flex-col gap-2.5 px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`grid size-4 shrink-0 place-items-center rounded-full border ${
                            pendingReason
                              ? "border-amber-600/70 dark:border-amber-400/70"
                              : !hasProbe
                                ? "border-muted-foreground/40"
                                : enabled
                                  ? installed
                                    ? "border-green-600/70 dark:border-green-400/70"
                                    : "border-amber-600/70 dark:border-amber-400/70"
                                  : "border-muted-foreground/40"
                          }`}
                        >
                          {(enabled || pendingReason) && (
                            <span
                              className={`size-2 rounded-full ${
                                pendingReason
                                  ? "bg-amber-600 dark:bg-amber-400"
                                  : !hasProbe
                                    ? "bg-muted-foreground/50"
                                    : installed
                                      ? "bg-green-600 dark:bg-green-400"
                                      : "bg-amber-600 dark:bg-amber-400"
                              }`}
                            />
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-medium text-foreground">ACP</span>
                            <span className="truncate font-mono text-muted-foreground">
                              {versionLabel}
                            </span>
                          </div>
                          <p
                            title={entry.description}
                            className="m-0 truncate text-xs text-muted-foreground"
                          >
                            {entry.description}
                          </p>
                        </div>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={`${entry.name} 更多操作`}
                            >
                              <EllipsisVertical className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-max min-w-40">
                            {enabled && !isDefault && (
                              <DropdownMenuItem onSelect={() => setPresetId(entry.id)}>
                                <Star aria-hidden="true" />
                                设为新建聊天默认
                              </DropdownMenuItem>
                            )}
                            {loginCmd && (
                              <DropdownMenuItem
                                onSelect={() => copyCommand(`login-${entry.id}`, loginCmd)}
                              >
                                <Terminal aria-hidden="true" />
                                复制登录命令
                              </DropdownMenuItem>
                            )}
                            {cmdText && (
                              <DropdownMenuItem
                                onSelect={() => copyCommand(`cmd-${entry.id}`, cmdText)}
                              >
                                <Copy aria-hidden="true" />
                                复制启动命令
                              </DropdownMenuItem>
                            )}
                            {(enabled || loginCmd || cmdText) && <DropdownMenuSeparator />}
                            <DropdownMenuItem onSelect={() => void probeAll([entry.id], true)}>
                              <RefreshCw aria-hidden="true" />
                              重新检测该 CLI
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      {hasProbe && !installed && installCmd && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="w-full border-green-600/60 text-green-600 hover:bg-green-600/10 dark:border-green-400/50 dark:text-green-400"
                          title={`复制安装命令：${installCmd}`}
                          onClick={() => copyCommand(`install-${entry.id}`, installCmd)}
                        >
                          {copiedId === `install-${entry.id}` ? "已复制安装命令" : "复制安装命令"}
                        </Button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                      <span className={`font-medium ${statusTextClass}`}>{statusText}</span>
                      {loginCmd ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="h-6 max-w-44 gap-1 px-1.5 text-muted-foreground hover:text-foreground"
                          title={`复制登录命令：${loginCmd}`}
                          onClick={() => copyCommand(`login-${entry.id}`, loginCmd)}
                        >
                          {copiedId === `login-${entry.id}` ? (
                            <Check aria-hidden="true" className="size-3 shrink-0" />
                          ) : (
                            <Terminal aria-hidden="true" className="size-3 shrink-0" />
                          )}
                          <span className="truncate font-mono text-[11px]">{loginCmd}</span>
                        </Button>
                      ) : (
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {cmdText || "—"}
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <p className="m-0 text-xs text-muted-foreground">
            至少保留 1 个已启用的 ACP Agent；仅剩 1 项时不可关闭。
          </p>

          {pendingChangeCount > 0 && (
            <div className="sticky bottom-0 z-10 mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover/95 px-4 py-3 shadow-md backdrop-blur-xs">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
                />
                <span className="truncate text-foreground">
                  有 {pendingChangeCount} 项未应用改动 · 应用后将重新连接 ACP Agent
                </span>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={resetDraft}>
                  放弃改动
                </Button>
                <Button type="submit" size="sm">
                  {saving ? "保存并应用中…" : "保存并应用"}
                </Button>
              </div>
            </div>
          )}
        </fieldset>
      )}
    </form>
  );
}
