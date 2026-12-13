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
import { useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { useSettingsHeaderAction, useSettingsUnsavedGuard } from "./settings-layout.tsx";

export const ADAPTED_AGENT_PRESET_IDS: readonly AgentPresetId[] = ["agy", "grok", "codex", "pi"];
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
  codex: "npm install -g @openai/codex",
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
  const { t } = useT();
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
        toast.success(t("settings.agent.copiedToast"));
        setTimeout(() => {
          setCopiedId((current) => (current === key ? null : current));
        }, 1500);
      })
      .catch(() => {
        toast.error(t("settings.agent.copyFailed"));
      });
  };

  const probeAll = useCallback(
    async (presetIds: readonly AgentPresetId[], notify = false) => {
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
        if (notify) toast.success(t("settings.agent.probeDoneToast"));
        return next;
      } finally {
        setProbing(false);
      }
    },
    [t],
  );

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
        if (active) setLoadError(t("settings.agent.loadError"));
      }
    })();
    return () => {
      active = false;
    };
  }, [probeAll, t]);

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

  useSettingsUnsavedGuard(pendingChangeCount > 0, t("settings.agent.unsavedGuard"));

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

  // 把已启用计数与重新检测按钮放到浮卡无下划线顶栏右侧，页面标题区更清爽。
  const headerAction = useMemo(
    () =>
      isDesktop && snapshot ? (
        <>
          <span className="font-mono text-[11px] text-muted-foreground">
            {t("settings.agent.counts", {
              enabled: enabledPresetIds.length,
              installed: installedCount,
            })}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={probing}
            onClick={() =>
              void probeAll(
                visiblePresets.map((entry) => entry.id),
                true,
              )
            }
          >
            <RefreshCw aria-hidden="true" className={`size-3 ${probing ? "animate-spin" : ""}`} />
            {t("settings.agent.reprobe")}
          </Button>
        </>
      ) : null,
    [enabledPresetIds.length, installedCount, probeAll, probing, snapshot, t, visiblePresets],
  );
  useSettingsHeaderAction(headerAction);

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
          const names = saved.enabledPresets
            .map((item) => item.name)
            .join(t("settings.agent.listSeparator"));
          toast.success(t("settings.agent.appliedToast", { name: saved.activePreset.name }), {
            description: t("settings.agent.appliedDesc", { names }),
          });
        } catch (reason) {
          toast.error(reason instanceof Error ? reason.message : t("settings.agent.saveFailed"));
        } finally {
          busy.current = false;
          setSaving(false);
        }
      }}
    >
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.agent.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.agent.subtitle")}</p>
      </header>

      {!isDesktop ? (
        <p className="text-sm text-muted-foreground">{t("settings.agent.desktopOnly")}</p>
      ) : !snapshot ? (
        <p role="status" className="text-sm text-muted-foreground">
          {loadError || t("settings.agent.loading")}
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
                ? t("settings.agent.version.probing")
                : installed
                  ? (formattedVersion ?? t("settings.agent.version.installed"))
                  : t("settings.agent.version.notInstalled");

              const pendingReason =
                !wasEnabled && enabled
                  ? t("settings.agent.pending.enable")
                  : wasEnabled && !enabled
                    ? t("settings.agent.pending.disable")
                    : !wasDefault && isDefault
                      ? t("settings.agent.pending.default")
                      : null;

              const statusText =
                pendingReason ??
                (!hasProbe
                  ? enabled
                    ? t("settings.agent.status.enabled")
                    : t("settings.agent.status.probing")
                  : enabled
                    ? installed
                      ? t("settings.agent.status.enabled")
                      : t("settings.agent.status.enabledNotInstalled")
                    : installed
                      ? t("settings.agent.status.installedDisabled")
                      : t("settings.agent.status.notInstalled"));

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
                  aria-label={t("settings.agent.enableAria", { name: entry.name })}
                  checked={enabled}
                  disabled={isOnlyEnabled}
                  onCheckedChange={(checked) => togglePreset(entry.id, checked)}
                />
              );

              return (
                <Card
                  key={entry.id}
                  className={`gap-0 overflow-hidden rounded-xl py-0 shadow-none ring-0 transition-colors ${
                    pendingReason
                      ? "border-amber-500/45 bg-surface-elevated/70"
                      : enabled
                        ? "border-border bg-surface-elevated/70"
                        : "border-border/70 bg-surface-elevated/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <AgentIcon presetId={entry.id} className="size-4 shrink-0" />
                      <span className="truncate text-sm font-medium">{entry.name}</span>
                      {isDefault && (
                        <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
                          {t("settings.agent.defaultBadge")}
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
                          {t("settings.agent.setDefault")}
                        </Button>
                      )}
                    </div>
                    {isOnlyEnabled ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">{switchControl}</span>
                        </TooltipTrigger>
                        <TooltipContent>{t("settings.agent.keepOneTooltip")}</TooltipContent>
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
                              aria-label={t("settings.agent.moreActionsAria", { name: entry.name })}
                            >
                              <EllipsisVertical className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-max min-w-40">
                            {enabled && !isDefault && (
                              <DropdownMenuItem onSelect={() => setPresetId(entry.id)}>
                                <Star aria-hidden="true" />
                                {t("settings.agent.setDefaultForNewChat")}
                              </DropdownMenuItem>
                            )}
                            {loginCmd && (
                              <DropdownMenuItem
                                onSelect={() => copyCommand(`login-${entry.id}`, loginCmd)}
                              >
                                <Terminal aria-hidden="true" />
                                {t("settings.agent.copyLoginCmd")}
                              </DropdownMenuItem>
                            )}
                            {cmdText && (
                              <DropdownMenuItem
                                onSelect={() => copyCommand(`cmd-${entry.id}`, cmdText)}
                              >
                                <Copy aria-hidden="true" />
                                {t("settings.agent.copyStartCmd")}
                              </DropdownMenuItem>
                            )}
                            {(enabled || loginCmd || cmdText) && <DropdownMenuSeparator />}
                            <DropdownMenuItem onSelect={() => void probeAll([entry.id], true)}>
                              <RefreshCw aria-hidden="true" />
                              {t("settings.agent.reprobeSingle")}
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
                          title={t("settings.agent.copyInstallCmdTitle", { cmd: installCmd })}
                          onClick={() => copyCommand(`install-${entry.id}`, installCmd)}
                        >
                          {copiedId === `install-${entry.id}`
                            ? t("settings.agent.copiedInstallCmd")
                            : t("settings.agent.copyInstallCmd")}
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
                          title={t("settings.agent.copyLoginCmdTitle", { cmd: loginCmd })}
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

          <p className="m-0 text-xs text-muted-foreground">{t("settings.agent.keepOneHint")}</p>

          {pendingChangeCount > 0 && (
            <div className="sticky bottom-0 z-10 mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover/95 px-4 py-2.5 shadow-elevation-floating backdrop-blur-xs">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
                />
                <span className="truncate text-foreground">
                  {t("settings.agent.pendingBanner", { count: pendingChangeCount })}
                </span>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={resetDraft}>
                  {t("settings.agent.discardChanges")}
                </Button>
                <Button type="submit" size="sm">
                  {saving
                    ? t("settings.agent.savingAndApplying")
                    : t("settings.agent.saveAndApply")}
                </Button>
              </div>
            </div>
          )}
        </fieldset>
      )}
    </form>
  );
}
