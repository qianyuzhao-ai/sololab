import type { AgentConfigSnapshot, AgentPresetId, AgentProbeResult } from "@sololab/desktop/api";
import { Check, Copy, RefreshCw, Terminal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { splitCommandLine } from "../../lib/coding/launch-config.ts";
import { connectAgent, refreshAgentStatus } from "../../lib/coding/use-agent.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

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
  const [snapshot, setSnapshot] = useState<AgentConfigSnapshot>();
  const [presetId, setPresetId] = useState<AgentPresetId>("agy");
  const [enabledPresetIds, setEnabledPresetIds] = useState<AgentPresetId[]>(["agy"]);
  const [customCommand, setCustomCommand] = useState("");
  const [customArgs, setCustomArgs] = useState("");
  const [customLoginCommand, setCustomLoginCommand] = useState("");
  const [probes, setProbes] = useState<Partial<Record<AgentPresetId, AgentProbeResult>>>({});
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedLoginId, setCopiedLoginId] = useState<AgentPresetId | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);

  const probeAll = useCallback(async (presetIds: readonly AgentPresetId[]) => {
    if (!isDesktop) return;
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
      setProbes(next);
    } finally {
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void desktop()
      .agent.getConfig()
      .then(
        (loaded) => {
          if (!active) return;
          setSnapshot(loaded);
          setPresetId(loaded.config.activePresetId);
          setEnabledPresetIds(loaded.config.enabledPresetIds);
          setCustomCommand(loaded.config.custom.command);
          setCustomArgs(formatArgsInput(loaded.config.custom.args));
          setCustomLoginCommand(loaded.config.custom.loginCommand ?? "");
          void probeAll(loaded.presets.map((entry) => entry.id));
        },
        () => active && setError("无法读取 ACP Agent 配置。"),
      );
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
  const enabledPresetOptions =
    snapshot?.presets.filter((entry) => enabledPresetIds.includes(entry.id)) ?? [];

  return (
    <form
      className="flex flex-col gap-8"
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
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">ACP Agent</h1>
        <p className="m-0 text-sm text-muted-foreground">
          可同时启用多个本机官方 ACP CLI，Coding
          工作台会汇总它们的历史会话，并在新建聊天时按模型自动切换。SoloLab
          只拉起本机命令，不触碰任何登录凭据。
        </p>
      </header>

      {!isDesktop ? (
        <p className="text-sm text-muted-foreground">请在 Mac App 中配置 ACP Agent。</p>
      ) : !snapshot ? (
        <p role="status" className="text-sm text-muted-foreground">
          {error || "正在读取设置…"}
        </p>
      ) : (
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-6">
          <SettingsGroup title="已启用的 ACP Agent">
            {snapshot.presets.map((entry) => {
              const enabled = enabledPresetIds.includes(entry.id);
              const probe = probes[entry.id];
              const isOnlyEnabled = enabled && enabledPresetIds.length === 1;
              const cmdText =
                entry.id === "custom"
                  ? [customCommand.trim(), customArgs.trim()].filter(Boolean).join(" ")
                  : [entry.command, ...entry.args].filter(Boolean).join(" ");
              const loginCmd =
                entry.id === "custom" ? customLoginCommand.trim() : entry.loginCommand;
              const statusSummary = probe?.installed
                ? [cmdText, probe.version ? `v${probe.version}` : ""].filter(Boolean).join(" · ")
                : entry.description;
              return (
                <SettingRow
                  key={entry.id}
                  title={
                    <span className="inline-flex items-center gap-2">
                      <span>{entry.name}</span>
                      {!probing && probe && (
                        <Badge variant={probe.installed ? "secondary" : "outline"}>
                          {probe.installed ? "已就绪" : "未安装"}
                        </Badge>
                      )}
                    </span>
                  }
                  description={statusSummary}
                >
                  <div className="flex items-center gap-2">
                    {loginCmd && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        title={`复制登录命令：${loginCmd}`}
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(loginCmd)
                            .then(() => {
                              setCopiedLoginId(entry.id);
                              setTimeout(() => {
                                setCopiedLoginId((current) =>
                                  current === entry.id ? null : current,
                                );
                              }, 1500);
                            })
                            .catch(() => {});
                        }}
                      >
                        {copiedLoginId === entry.id ? (
                          <Check aria-hidden="true" className="size-3.5" />
                        ) : (
                          <Terminal aria-hidden="true" className="size-3.5" />
                        )}
                        <span className="font-mono text-xs">{loginCmd}</span>
                        {copiedLoginId !== entry.id && (
                          <Copy aria-hidden="true" className="size-3 text-muted-foreground" />
                        )}
                      </Button>
                    )}
                    <Switch
                      aria-label={`启用 ${entry.name}`}
                      checked={enabled}
                      disabled={isOnlyEnabled}
                      onCheckedChange={(checked) => togglePreset(entry.id, checked)}
                    />
                  </div>
                </SettingRow>
              );
            })}

            <SettingRow
              title="新建聊天默认 Agent"
              description="打开新聊天草稿时默认选中的 Agent；发送前仍可直接在输入框模型选择器里切换。"
            >
              <NativeSelect
                aria-label="新建聊天默认 Agent"
                value={presetId}
                onChange={(event) => {
                  setPresetId(event.target.value as AgentPresetId);
                  setError("");
                  setNotice("");
                }}
              >
                {enabledPresetOptions.map((entry) => (
                  <NativeSelectOption key={entry.id} value={entry.id}>
                    {entry.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingRow>
          </SettingsGroup>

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

          <div className="flex justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={probing}
              onClick={() => void probeAll(snapshot.presets.map((entry) => entry.id))}
            >
              <RefreshCw aria-hidden="true" className={probing ? "animate-spin" : undefined} />
              重新检测本机 CLI
            </Button>
            <Button type="submit">{saving ? "保存并应用中…" : "保存并应用"}</Button>
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          )}
        </fieldset>
      )}
    </form>
  );
}
