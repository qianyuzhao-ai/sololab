import type {
  AgentConfigSnapshot,
  AgentPreset,
  AgentPresetId,
  AgentProbeResult,
} from "@sololab/desktop/api";
import { Check, Copy, RefreshCw, Terminal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { splitCommandLine } from "../../lib/coding/launch-config.ts";
import { connectAgent } from "../../lib/coding/use-agent.tsx";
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
  customCommand: string;
  customArgs: string;
  customLoginCommand: string;
}): {
  activePresetId: AgentPresetId;
  custom: { command: string; args: string[]; loginCommand?: string };
} {
  const command = input.customCommand.trim();
  const args = parseArgsInput(input.customArgs);
  const loginCommand = input.customLoginCommand.trim();
  return {
    activePresetId: input.presetId,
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
  const [customCommand, setCustomCommand] = useState("");
  const [customArgs, setCustomArgs] = useState("");
  const [customLoginCommand, setCustomLoginCommand] = useState("");
  const [probe, setProbe] = useState<AgentProbeResult>();
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedLogin, setCopiedLogin] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);

  const runProbe = useCallback(async (targetPresetId: AgentPresetId) => {
    if (!isDesktop) return;
    setProbing(true);
    try {
      const result = await desktop().agent.probeAgent(targetPresetId);
      setProbe(result);
    } catch {
      setProbe(undefined);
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
          setCustomCommand(loaded.config.custom.command);
          setCustomArgs(formatArgsInput(loaded.config.custom.args));
          setCustomLoginCommand(loaded.config.custom.loginCommand ?? "");
          void runProbe(loaded.config.activePresetId);
        },
        () => active && setError("无法读取 ACP Agent 配置。"),
      );
    return () => {
      active = false;
    };
  }, [runProbe]);

  const selectedPreset: AgentPreset | undefined = snapshot?.presets.find(
    (entry) => entry.id === presetId,
  );
  const isCustom = presetId === "custom";
  const displayCommand = isCustom
    ? [customCommand.trim(), customArgs.trim()].filter(Boolean).join(" ")
    : [selectedPreset?.command ?? "", ...(selectedPreset?.args ?? [])].filter(Boolean).join(" ");
  const displayLoginCommand = isCustom
    ? customLoginCommand.trim()
    : probe?.loginCommand || selectedPreset?.loginCommand || "";

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!snapshot || busy.current) return;
        if (isCustom && !customCommand.trim()) {
          setError("自定义 ACP Agent 需要填写启动命令。");
          return;
        }
        busy.current = true;
        setSaving(true);
        setError("");
        setNotice("");
        try {
          const payload = buildAgentConfigInput({
            presetId,
            customCommand,
            customArgs,
            customLoginCommand,
          });
          const saved = await desktop().agent.saveConfig(payload);
          setSnapshot(saved);
          await runProbe(saved.config.activePresetId);
          // 触发 Coding 工作台按新配置重连（若 CLI 缺失或未登录，工作台状态会自动切到对应引导页）。
          await connectAgent({ restart: true }).catch(() => {});
          setNotice(`已切换到 ${saved.activePreset.name}。`);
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
          选择 Coding 工作台连接的本机官方 ACP CLI。SoloLab 只拉起本机命令，不触碰任何登录凭据。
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
          <SettingsGroup title="后端连接">
            <SettingRow
              title="Agent 预设"
              description={selectedPreset?.description || "选择本机已安装的 ACP 编码 Agent。"}
            >
              <NativeSelect
                aria-label="Agent 预设"
                value={presetId}
                onChange={(event) => {
                  const next = event.target.value as AgentPresetId;
                  setPresetId(next);
                  setError("");
                  setNotice("");
                  void runProbe(next);
                }}
              >
                {snapshot.presets.map((entry) => (
                  <NativeSelectOption key={entry.id} value={entry.id}>
                    {entry.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingRow>

            {isCustom ? (
              <>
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
              </>
            ) : (
              <SettingRow title="启动命令" description="由本机子进程经标准 stdio JSON-RPC 启动。">
                <code
                  data-selectable
                  className="rounded-md bg-background px-2.5 py-1 font-mono text-xs text-foreground"
                >
                  {displayCommand || "—"}
                </code>
              </SettingRow>
            )}
          </SettingsGroup>

          <SettingsGroup title="本机状态与登录">
            <SettingRow
              title="CLI 检测"
              description={
                probing
                  ? "正在检测本机可执行文件与版本…"
                  : probe?.installed
                    ? [probe.resolvedPath, probe.version ? `v${probe.version}` : ""]
                        .filter(Boolean)
                        .join(" · ")
                    : probe?.error ||
                      "未在 PATH（含 ~/.local/bin、/opt/homebrew/bin）中找到该命令。"
              }
            >
              <div className="flex items-center gap-2">
                {!probing && probe && (
                  <Badge variant={probe.installed ? "secondary" : "destructive"}>
                    {probe.installed ? "已就绪" : "未安装"}
                  </Badge>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={probing}
                  onClick={() => void runProbe(presetId)}
                >
                  <RefreshCw aria-hidden="true" className={probing ? "animate-spin" : undefined} />
                  重新检测
                </Button>
              </div>
            </SettingRow>

            {displayLoginCommand && (
              <SettingRow
                title="本机登录方式"
                description="如果工作台提示需要登录，在终端运行官方登录命令即可，SoloLab 会自动复用。"
              >
                <div className="flex items-center gap-1.5">
                  <code
                    data-selectable
                    className="flex items-center gap-1.5 rounded-md bg-background px-2.5 py-1 font-mono text-xs text-foreground"
                  >
                    <Terminal aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    {displayLoginCommand}
                  </code>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="复制登录命令"
                    title={copiedLogin ? "已复制" : "复制登录命令"}
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(displayLoginCommand)
                        .then(() => {
                          setCopiedLogin(true);
                          setTimeout(() => setCopiedLogin(false), 1500);
                        })
                        .catch(() => {});
                    }}
                  >
                    {copiedLogin ? <Check /> : <Copy />}
                  </Button>
                </div>
              </SettingRow>
            )}
          </SettingsGroup>

          <div className="flex justify-end gap-2">
            <Button type="submit">{saving ? "保存并切换中…" : "保存并应用"}</Button>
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
