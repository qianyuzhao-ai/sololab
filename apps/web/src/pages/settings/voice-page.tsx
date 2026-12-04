import type { VoiceSettings } from "@sololab/desktop/api";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

const REGION_PRESETS = {
  beijing: {
    label: "阿里云百炼 · 中国北京（默认）",
    url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  },
  singapore: {
    label: "阿里云百炼 · 新加坡",
    url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
  },
  custom: {
    label: "自定义地址",
    url: "",
  },
} as const;

type RegionKey = keyof typeof REGION_PRESETS;

function inferRegion(baseURL: string): RegionKey {
  const normalized = baseURL.replace(/\/+$/, "");
  if (normalized === REGION_PRESETS.beijing.url) return "beijing";
  if (normalized === REGION_PRESETS.singapore.url) return "singapore";
  return "custom";
}

const connectionKey = (settings: VoiceSettings) =>
  JSON.stringify([
    settings.baseURL,
    settings.asrModel,
    settings.polishEnabled,
    settings.polishModel,
  ]);

export function VoicePage() {
  const [settings, setSettings] = useState<VoiceSettings>();
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [savedConnection, setSavedConnection] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void desktop()
      .voice.settings()
      .then(
        (value) => {
          if (active) {
            setSettings(value);
            setSavedConnection(connectionKey(value));
          }
        },
        () => active && setError("无法读取语音输入设置，请检查钥匙串授权后重新打开设置。"),
      );
    return () => {
      active = false;
    };
  }, []);

  const region = settings ? inferRegion(settings.baseURL) : "beijing";

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!settings || busy.current) return;
        busy.current = true;
        setSaving(true);
        setError("");
        setNotice("");
        try {
          const saved = await desktop().voice.saveSettings({
            baseURL: settings.baseURL,
            asrModel: settings.asrModel,
            polishEnabled: settings.polishEnabled,
            polishModel: settings.polishModel,
            ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          });
          setSettings(saved);
          setSavedConnection(connectionKey(saved));
          setApiKey("");
          setNotice("已保存。密钥存放在 macOS 钥匙串；保存不会调用模型。");
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "保存失败，请重试");
        } finally {
          busy.current = false;
          setSaving(false);
        }
      }}
    >
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">语音输入</h1>
        <p className="m-0 text-sm text-muted-foreground">
          使用阿里云百炼 DashScope
          实时转写中英混合口述，每说完一句自动去掉口水词、理顺表达。未整理完的文字先以灰色显示，处理完成后变为正常颜色，可继续连续口述。
        </p>
      </header>
      {!isDesktop ? (
        <p>请在 Mac App 中配置语音输入。</p>
      ) : !settings ? (
        <p role="status">{error || "正在读取设置…"}</p>
      ) : (
        <fieldset disabled={saving || testing} className="flex min-w-0 flex-col gap-6">
          <SettingsGroup title="DashScope 连接">
            <SettingRow title="接入地域" description="切换地域后需填写对应地域的 API Key。">
              <NativeSelect
                aria-label="接入地域"
                value={region}
                onChange={(event) => {
                  const nextRegion = event.target.value as RegionKey;
                  if (nextRegion === "custom") return;
                  const nextUrl = REGION_PRESETS[nextRegion].url;
                  setSettings({ ...settings, baseURL: nextUrl, hasKey: false });
                  setApiKey("");
                  setNotice("");
                }}
              >
                {Object.entries(REGION_PRESETS).map(([key, item]) => (
                  <NativeSelectOption key={key} value={key}>
                    {item.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingRow>
            <SettingRow
              title="API 地址"
              description="OpenAI 兼容接口根地址或百炼专属域名（HTTPS）。"
            >
              <Input
                aria-label="API 地址"
                type="url"
                required
                value={settings.baseURL}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  setSettings({ ...settings, baseURL: event.target.value, hasKey: false });
                  setApiKey("");
                }}
              />
            </SettingRow>
            <SettingRow
              title="API Key"
              description={
                settings.hasKey
                  ? "已保存；留空保持原密钥。"
                  : "从阿里云百炼控制台获取，仅保存在本机钥匙串。"
              }
            >
              <Input
                aria-label="API Key"
                type="password"
                required={!settings.hasKey}
                value={apiKey}
                spellCheck={false}
                autoComplete="off"
                placeholder="sk-..."
                onChange={(event) => setApiKey(event.target.value)}
              />
            </SettingRow>
          </SettingsGroup>

          <SettingsGroup title="识别与口述整理">
            <SettingRow
              title="语音识别模型"
              description="非实时模型（qwen3-asr-flash / qwen-audio-3.1-asr-flash）会在停顿后自动分段转写；流式模型（qwen-audio-3.1-asr-flash-streaming / qwen-audio-3.1-asr-flash-message / qwen3-asr-flash-realtime）会通过 WebSocket 边说边出字。"
            >
              <Input
                aria-label="语音识别模型"
                required
                value={settings.asrModel}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setSettings({ ...settings, asrModel: event.target.value })}
              />
            </SettingRow>
            <SettingRow
              title="去掉口水词并理顺表达"
              description="识别后自动理解原意、去掉“嗯/那个/就是”等口水词，保留中英术语。"
            >
              <Switch
                aria-label="去掉口水词并理顺表达"
                checked={settings.polishEnabled}
                onCheckedChange={(checked) => setSettings({ ...settings, polishEnabled: checked })}
              />
            </SettingRow>
            {settings.polishEnabled && (
              <SettingRow
                title="口述整理模型"
                description="默认使用 qwen-flash；支持 qwen4-35b-a3b 等混合思考模型（会自动开启流式请求并关闭思考过程）。"
              >
                <Input
                  aria-label="口述整理模型"
                  required
                  value={settings.polishModel}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) =>
                    setSettings({ ...settings, polishModel: event.target.value })
                  }
                />
              </SettingRow>
            )}
          </SettingsGroup>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={
                !settings.hasKey || Boolean(apiKey) || savedConnection !== connectionKey(settings)
              }
              onClick={async () => {
                if (busy.current) return;
                busy.current = true;
                setTesting(true);
                setError("");
                setNotice("");
                try {
                  await desktop().voice.testConnection();
                  setNotice("连接成功，DashScope API Key 和模型配置可用。");
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : "连接测试失败");
                } finally {
                  busy.current = false;
                  setTesting(false);
                }
              }}
            >
              {testing ? "测试中…" : "测试连接"}
            </Button>
            <Button type="submit">{saving ? "保存中…" : "保存配置"}</Button>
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
