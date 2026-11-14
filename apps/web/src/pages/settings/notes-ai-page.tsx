import type { NotesAIProvider, NotesAISettings } from "@sololab/desktop/api";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

const providers = {
  deepseek: { label: "DeepSeek", url: "https://api.deepseek.com", model: "deepseek-flash" },
  openai: { label: "OpenAI", url: "https://api.openai.com/v1", model: "" },
  xai: { label: "Grok", url: "https://api.x.ai/v1", model: "" },
  google: {
    label: "Google Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta",
    model: "",
  },
};
const connectionKey = (settings: NotesAISettings) =>
  JSON.stringify([settings.provider, settings.model, settings.baseURL]);

export function NotesAIPage() {
  const [settings, setSettings] = useState<NotesAISettings>();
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
      .notesAI.settings()
      .then(
        (value) => {
          if (active) {
            setSettings(value);
            setSavedConnection(connectionKey(value));
          }
        },
        () => active && setError("无法读取笔记 AI 设置，请检查钥匙串授权后重新打开设置。"),
      );
    return () => {
      active = false;
    };
  }, []);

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
          const saved = await desktop().notesAI.saveSettings({
            provider: settings.provider,
            model: settings.model,
            baseURL: settings.baseURL,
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
        <h1 className="m-0 text-2xl font-semibold">笔记 AI</h1>
        <p className="m-0 text-sm text-muted-foreground">
          使用你自己的模型 API。调用时，笔记上下文会发送给选定的服务商。
        </p>
      </header>
      {!isDesktop ? (
        <p>请在 Mac App 中配置笔记 AI。</p>
      ) : !settings ? (
        <p role="status">{error || "正在读取设置…"}</p>
      ) : (
        <fieldset disabled={saving || testing} className="flex min-w-0 flex-col gap-6">
          <SettingsGroup title="模型连接">
            <SettingRow title="服务商" description="切换服务商后需填写对应密钥。">
              <NativeSelect
                aria-label="服务商"
                value={settings.provider}
                onChange={(event) => {
                  const provider = event.target.value as NotesAIProvider;
                  setSettings({
                    provider,
                    model: providers[provider].model,
                    baseURL: providers[provider].url,
                    hasKey: false,
                  });
                  setApiKey("");
                  setNotice("");
                }}
              >
                {Object.entries(providers).map(([value, provider]) => (
                  <NativeSelectOption key={value} value={value}>
                    {provider.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingRow>
            <SettingRow title="模型 ID" description="使用服务商提供的准确模型名称。">
              <Input
                aria-label="模型 ID"
                required
                value={settings.model}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setSettings({ ...settings, model: event.target.value })}
              />
            </SettingRow>
            <SettingRow title="API 地址" description="修改地址后需填写该地址对应的密钥。">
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
                settings.hasKey ? "已保存；留空保持原密钥。" : "仅保存在本机钥匙串，不回显密钥。"
              }
            >
              <Input
                aria-label="API Key"
                type="password"
                required={!settings.hasKey}
                value={apiKey}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setApiKey(event.target.value)}
              />
            </SettingRow>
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
                  await desktop().notesAI.testConnection();
                  setNotice("连接成功，流式输出和笔记编辑工具调用通过。");
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : "连接测试失败");
                } finally {
                  busy.current = false;
                  setTesting(false);
                }
              }}
            >
              {testing ? "测试中…" : "测试连接（会调用模型）"}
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
