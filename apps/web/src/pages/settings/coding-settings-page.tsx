import type { AgentConfigSnapshot, AgentPresetId, AgentProbeResult } from "@sololab/desktop/api";
import { Check, Copy, EllipsisVertical, RefreshCw, Star, Terminal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { Input } from "../../components/ui/input.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { splitCommandLine } from "../../lib/coding/launch-config.ts";
import { connectAgent, refreshAgentStatus } from "../../lib/coding/use-agent.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

const INSTALL_COMMANDS: Partial<Record<AgentPresetId, string>> = {
  agy: "curl -fsSL https://antigravity.google/install.sh | bash",
  grok: "curl -fsSL https://x.ai/cli/install.sh | bash",
  codex: "npm install -g @openai/codex",
  claude: "npm install -g @anthropic-ai/claude-code",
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
    () => cachedSnapshot?.config.activePresetId ?? "agy",
  );
  const [enabledPresetIds, setEnabledPresetIds] = useState<AgentPresetId[]>(
    () => cachedSnapshot?.config.enabledPresetIds ?? ["agy"],
  );
  const [customCommand, setCustomCommand] = useState(
    () => cachedSnapshot?.config.custom.command ?? "",
  );
  const [customArgs, setCustomArgs] = useState(() =>
    cachedSnapshot ? formatArgsInput(cachedSnapshot.config.custom.args) : "",
  );
  const [customLoginCommand, setCustomLoginCommand] = useState(
    () => cachedSnapshot?.config.custom.loginCommand ?? "",
  );
  const [probes, setProbes] = useState<Partial<Record<AgentPresetId, AgentProbeResult>>>(
    () => cachedProbes,
  );
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);

  const copyCommand = (key: string, value: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopiedId(key);
        setTimeout(() => {
          setCopiedId((current) => (current === key ? null : current));
        }, 1500);
      })
      .catch(() => {});
  };

  const probeAll = useCallback(async (presetIds: readonly AgentPresetId[]) => {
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
        // 首次打开尚未探测过时，等首轮 probeAll 完成后再一次性渲染卡片，避免「未安装/检测中」闪烁。
        if (Object.keys(cachedProbes).length === 0) {
          await probeAll(loaded.presets.map((entry) => entry.id));
          if (!active) return;
        } else {
          void probeAll(loaded.presets.map((entry) => entry.id));
        }
        setSnapshot(loaded);
        setPresetId(loaded.config.activePresetId);
        setEnabledPresetIds(loaded.config.enabledPresetIds);
        setCustomCommand(loaded.config.custom.command);
        setCustomArgs(formatArgsInput(loaded.config.custom.args));
        setCustomLoginCommand(loaded.config.custom.loginCommand ?? "");
      } catch {
        if (active) setError("无法读取 ACP Agent 配置。");
      }
    })();
    return () => {
      active = false;
    };
  }, [probeAll]);

  const togglePreset = (targetId: AgentPresetId, checked: boolean) => {
    setError("");
    setNotice("");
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

  const customEnabled = enabledPresetIds.includes("custom");
  const installedCount = snapshot
    ? snapshot.presets.filter((entry) => probes[entry.id]?.installed).length
    : 0;
  const defaultPresetName =
    snapshot?.presets.find((entry) => entry.id === presetId)?.name ?? presetId;

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!snapshot || busy.current) return;
        if (customEnabled && !customCommand.trim()) {
          setError("启用自定义 ACP Agent 时需要填写启动命令。");
          return;
        }
        busy.current = true;
        setSaving(true);
        setError("");
        setNotice("");
        try {
          const payload = buildAgentConfigInput({
            presetId,
            enabledPresetIds,
            customCommand,
            customArgs,
            customLoginCommand,
          });
          const saved = await desktop().agent.saveConfig(payload);
          cachedSnapshot = saved;
          setSnapshot(saved);
          setPresetId(saved.config.activePresetId);
          setEnabledPresetIds(saved.config.enabledPresetIds);
          await probeAll(saved.presets.map((entry) => entry.id));
          await connectAgent({ forceReconnect: true }).catch(() => {});
          await refreshAgentStatus().catch(() => {});
          const names = saved.enabledPresets.map((item) => item.name).join("、");
          setNotice(`已保存：启用 ${names}（默认：${saved.activePreset.name}）。`);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "保存配置失败，请重试。");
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
              onClick={() => void probeAll(snapshot.presets.map((entry) => entry.id))}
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
          {error || "正在读取设置…"}
        </p>
      ) : (
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-6">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {snapshot.presets.map((entry) => {
              const enabled = enabledPresetIds.includes(entry.id);
              const isDefault = presetId === entry.id;
              const probe = probes[entry.id];
              const hasProbe = probe !== undefined;
              const installed = Boolean(probe?.installed);
              const isOnlyEnabled = enabled && enabledPresetIds.length === 1;
              const cmdText =
                entry.id === "custom"
                  ? [customCommand.trim(), customArgs.trim()].filter(Boolean).join(" ")
                  : [entry.command, ...entry.args].filter(Boolean).join(" ");
              const loginCmd =
                entry.id === "custom" ? customLoginCommand.trim() : entry.loginCommand;
              const installCmd = INSTALL_COMMANDS[entry.id];
              const formattedVersion = formatProbeVersion(probe?.version);
              const versionLabel = !hasProbe
                ? "检测中…"
                : installed
                  ? (formattedVersion ?? "已安装")
                  : entry.id === "custom" && !cmdText
                    ? "未配置"
                    : "未安装";

              const statusText = !hasProbe
                ? enabled
                  ? "已启用"
                  : "检测中…"
                : enabled
                  ? installed
                    ? "已启用"
                    : "已启用 · 未安装"
                  : installed
                    ? "已安装 · 未启用"
                    : "未安装";

              const statusTextClass = !hasProbe
                ? "text-muted-foreground"
                : enabled
                  ? installed
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                  : "text-muted-foreground";

              return (
                <Card
                  key={entry.id}
                  className={`gap-0 py-0 ring-0 transition-colors ${
                    enabled ? "border-foreground/20 bg-muted/80" : "border-border bg-muted/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <AgentIcon presetId={entry.id} className="size-4" />
                      <span className="truncate text-sm font-medium">{entry.name}</span>
                      {isDefault && (
                        <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
                          默认
                        </Badge>
                      )}
                    </div>
                    <Switch
                      aria-label={`启用 ${entry.name}`}
                      checked={enabled}
                      disabled={isOnlyEnabled}
                      onCheckedChange={(checked) => togglePreset(entry.id, checked)}
                    />
                  </div>

                  <CardContent className="flex flex-col divide-y divide-border/60 p-0">
                    <div className="flex flex-col gap-2.5 px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`grid size-4 shrink-0 place-items-center rounded-full border ${
                            !hasProbe
                              ? "border-muted-foreground/40"
                              : enabled
                                ? installed
                                  ? "border-emerald-600/70 dark:border-emerald-400/70"
                                  : "border-amber-600/70 dark:border-amber-400/70"
                                : "border-muted-foreground/40"
                          }`}
                        >
                          {enabled && (
                            <span
                              className={`size-2 rounded-full ${
                                !hasProbe
                                  ? "bg-muted-foreground/50"
                                  : installed
                                    ? "bg-emerald-600 dark:bg-emerald-400"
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

                        {(installed || !installCmd) && (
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
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setPresetId(entry.id);
                                    setError("");
                                    setNotice("");
                                  }}
                                >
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
                              <DropdownMenuItem onSelect={() => void probeAll([entry.id])}>
                                <RefreshCw aria-hidden="true" />
                                重新检测该 CLI
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>

                      {hasProbe && !installed && installCmd && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="w-full border-emerald-600/60 text-emerald-600 hover:bg-emerald-600/10 dark:border-emerald-400/50 dark:text-emerald-400"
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

          {customEnabled && (
            <SettingsGroup title="自定义 ACP Agent">
              <SettingRow title="启动命令" description="可执行文件名或绝对路径，例如 agy。">
                <Input
                  aria-label="启动命令"
                  required
                  value={customCommand}
                  placeholder="agy"
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => setCustomCommand(event.target.value)}
                />
              </SettingRow>
              <SettingRow title="启动参数" description="传给 CLI 的参数，用空格分隔，例如 acp。">
                <Input
                  aria-label="启动参数"
                  value={customArgs}
                  placeholder="acp"
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => setCustomArgs(event.target.value)}
                />
              </SettingRow>
              <SettingRow
                title="登录引导命令"
                description="可选；当 Agent 返回未登录时展示给你的参考命令。"
              >
                <Input
                  aria-label="登录引导命令"
                  value={customLoginCommand}
                  placeholder="agy acp --login"
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => setCustomLoginCommand(event.target.value)}
                />
              </SettingRow>
            </SettingsGroup>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 text-sm">
              {error ? (
                <p role="alert" className="m-0 text-destructive">
                  {error}
                </p>
              ) : notice ? (
                <p role="status" className="m-0 text-muted-foreground">
                  {notice}
                </p>
              ) : (
                <p className="m-0 text-xs text-muted-foreground">
                  新建聊天默认：{defaultPresetName}（可在卡片右上角 ⋯ 中修改，点击右侧保存生效）
                </p>
              )}
            </div>
            <Button type="submit">{saving ? "保存并应用中…" : "保存并应用"}</Button>
          </div>
        </fieldset>
      )}
    </form>
  );
}
