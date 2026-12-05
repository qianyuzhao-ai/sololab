import {
  AI_PROVIDER_DEFAULTS,
  AI_PROVIDER_IDS,
  type AIProviderId,
  type AISettings,
  type AITestFeature,
  DASHSCOPE_REGION_URLS,
  type ScreenshotTargetLanguage,
} from "@sololab/desktop/api";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

const DASHSCOPE_REGIONS = {
  beijing: { label: "阿里云百炼 · 中国北京（默认）", url: DASHSCOPE_REGION_URLS.beijing },
  singapore: { label: "阿里云百炼 · 新加坡", url: DASHSCOPE_REGION_URLS.singapore },
  custom: { label: "自定义地址", url: "" },
} as const;

type DashScopeRegionKey = keyof typeof DASHSCOPE_REGIONS;

function inferDashScopeRegion(baseURL: string): DashScopeRegionKey {
  const normalized = baseURL.replace(/\/+$/, "");
  if (normalized === DASHSCOPE_REGIONS.beijing.url) return "beijing";
  if (normalized === DASHSCOPE_REGIONS.singapore.url) return "singapore";
  return "custom";
}

function assignmentsKey(settings: AISettings): string {
  return JSON.stringify({
    notes: settings.notes,
    voice: settings.voice,
    screenshotTranslate: settings.screenshotTranslate,
  });
}

const TARGET_LANGUAGES: Array<{ value: ScreenshotTargetLanguage; label: string }> = [
  { value: "auto", label: "自动（中英互译 / 外译中）" },
  { value: "zh-CN", label: "简体中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
];

export function AISettingsPage() {
  const [settings, setSettings] = useState<AISettings>();
  const [savedAssignments, setSavedAssignments] = useState("");
  const [loadError, setLoadError] = useState("");

  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>("dashscope");
  const [providerBaseURL, setProviderBaseURL] = useState<string>(
    AI_PROVIDER_DEFAULTS.dashscope.baseURL,
  );
  const [providerApiKey, setProviderApiKey] = useState("");
  const [savingProvider, setSavingProvider] = useState(false);
  const [providerError, setProviderError] = useState("");
  const [providerNotice, setProviderNotice] = useState("");

  const [savingAssignments, setSavingAssignments] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");
  const [assignmentNotice, setAssignmentNotice] = useState("");

  const [testingFeature, setTestingFeature] = useState<AITestFeature | null>(null);
  const [testNotice, setTestNotice] = useState<{
    feature: AITestFeature;
    ok: boolean;
    message: string;
  } | null>(null);

  const busyRef = useRef(false);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void desktop()
      .ai.settings()
      .then(
        (value) => {
          if (!active) return;
          setSettings(value);
          setSavedAssignments(assignmentsKey(value));
          setProviderBaseURL(value.providers.dashscope.baseURL);
        },
        () => {
          if (active) {
            setLoadError("无法读取 AI 模型设置，请检查钥匙串授权后重新打开设置。");
          }
        },
      );
    return () => {
      active = false;
    };
  }, []);

  const switchSelectedProvider = (id: AIProviderId) => {
    setSelectedProvider(id);
    if (settings) {
      setProviderBaseURL(settings.providers[id].baseURL);
    }
    setProviderApiKey("");
    setProviderError("");
    setProviderNotice("");
  };

  const handleSaveProvider = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!settings || busyRef.current) return;
    busyRef.current = true;
    setSavingProvider(true);
    setProviderError("");
    setProviderNotice("");
    try {
      const saved = await desktop().ai.saveSettings({
        provider: {
          id: selectedProvider,
          baseURL: providerBaseURL,
          ...(providerApiKey.trim() ? { apiKey: providerApiKey.trim() } : {}),
        },
      });
      setSettings(saved);
      setProviderBaseURL(saved.providers[selectedProvider].baseURL);
      setProviderApiKey("");
      setProviderNotice(
        `已保存「${AI_PROVIDER_DEFAULTS[selectedProvider].label}」连接配置，密钥已安全存入 macOS 钥匙串。`,
      );
    } catch (reason) {
      setProviderError(reason instanceof Error ? reason.message : "保存失败，请重试");
    } finally {
      busyRef.current = false;
      setSavingProvider(false);
    }
  };

  const handleSaveAssignments = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!settings || busyRef.current) return;
    busyRef.current = true;
    setSavingAssignments(true);
    setAssignmentError("");
    setAssignmentNotice("");
    try {
      const saved = await desktop().ai.saveSettings({
        notes: settings.notes,
        voice: settings.voice,
        screenshotTranslate: settings.screenshotTranslate,
      });
      setSettings(saved);
      setSavedAssignments(assignmentsKey(saved));
      setAssignmentNotice("已保存各功能的模型分配。");
    } catch (reason) {
      setAssignmentError(reason instanceof Error ? reason.message : "保存失败，请重试");
    } finally {
      busyRef.current = false;
      setSavingAssignments(false);
    }
  };

  const handleTest = async (feature: AITestFeature) => {
    if (!settings || busyRef.current) return;
    busyRef.current = true;
    setTestingFeature(feature);
    setTestNotice(null);
    try {
      await desktop().ai.testConnection(feature);
      const okMessages: Record<AITestFeature, string> = {
        notes: "连接成功，笔记 AI 流式输出与工具调用正常。",
        voice: "连接成功，语音识别与口述整理接口可用。",
        screenshotTranslate: "连接成功，截屏翻译模型返回正常。",
      };
      setTestNotice({ feature, ok: true, message: okMessages[feature] });
    } catch (reason) {
      setTestNotice({
        feature,
        ok: false,
        message: reason instanceof Error ? reason.message : "连接测试失败",
      });
    } finally {
      busyRef.current = false;
      setTestingFeature(null);
    }
  };

  if (!isDesktop) {
    return (
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl font-semibold">AI 模型</h1>
          <p className="m-0 text-sm text-muted-foreground">
            统一管理笔记 AI、语音输入与截屏翻译的模型服务商和密钥。
          </p>
        </header>
        <p className="text-sm text-muted-foreground">请在 Mac App 中配置 AI 模型与密钥。</p>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl font-semibold">AI 模型</h1>
        </header>
        <p role="status" className="text-sm text-muted-foreground">
          {loadError || "正在读取设置…"}
        </p>
      </div>
    );
  }

  const currentProviderCfg = settings.providers[selectedProvider];
  const assignmentsDirty = savedAssignments !== assignmentsKey(settings);
  const dashScopeRegion =
    selectedProvider === "dashscope" ? inferDashScopeRegion(providerBaseURL) : "custom";

  const renderProviderOptions = () =>
    AI_PROVIDER_IDS.map((id) => {
      const hasKey = settings.providers[id].hasKey;
      return (
        <NativeSelectOption key={id} value={id}>
          {`${AI_PROVIDER_DEFAULTS[id].label}${hasKey ? "（已配置）" : "（未配置）"}`}
        </NativeSelectOption>
      );
    });

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">AI 模型</h1>
        <p className="m-0 text-sm text-muted-foreground">
          在这里统一配置各家服务商密钥，并为「笔记
          AI」「语音输入」「截屏翻译」分别指定使用的模型。密钥仅存在本机 macOS 钥匙串。
        </p>
      </header>

      <form className="flex flex-col gap-4" onSubmit={handleSaveProvider}>
        <SettingsGroup title="服务商与密钥">
          <div className="flex flex-wrap gap-1.5 py-3">
            {AI_PROVIDER_IDS.map((id) => {
              const active = selectedProvider === id;
              const configured = settings.providers[id].hasKey;
              return (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={active ? "default" : "outline"}
                  onClick={() => switchSelectedProvider(id)}
                  className="gap-1.5"
                >
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      configured ? "bg-green-600 dark:bg-green-400" : "bg-muted-foreground/40"
                    }`}
                  />
                  {AI_PROVIDER_DEFAULTS[id].label}
                </Button>
              );
            })}
          </div>

          {selectedProvider === "dashscope" && (
            <SettingRow title="接入地域" description="切换地域后需填写对应地域的 API Key。">
              <NativeSelect
                aria-label="接入地域"
                value={dashScopeRegion}
                onChange={(event) => {
                  const nextRegion = event.target.value as DashScopeRegionKey;
                  if (nextRegion === "custom") return;
                  setProviderBaseURL(DASHSCOPE_REGIONS[nextRegion].url);
                  setProviderApiKey("");
                  setProviderNotice("");
                }}
              >
                {Object.entries(DASHSCOPE_REGIONS).map(([key, item]) => (
                  <NativeSelectOption key={key} value={key}>
                    {item.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingRow>
          )}

          <SettingRow
            title="API 地址"
            description="必须使用 HTTPS 地址；修改地址后需填写该地址对应的密钥。"
          >
            <Input
              aria-label="服务商 API 地址"
              type="url"
              required
              value={providerBaseURL}
              spellCheck={false}
              autoComplete="off"
              className="w-68"
              onChange={(event) => {
                setProviderBaseURL(event.target.value);
                setProviderApiKey("");
                setProviderNotice("");
              }}
            />
          </SettingRow>

          <SettingRow
            title="API Key"
            description={
              currentProviderCfg.hasKey &&
              providerBaseURL.replace(/\/+$/, "") === currentProviderCfg.baseURL
                ? "当前地址已保存密钥；留空保持原密钥。"
                : "仅保存在本机钥匙串，不回显。"
            }
          >
            <Input
              aria-label="服务商 API Key"
              type="password"
              required={
                !(
                  currentProviderCfg.hasKey &&
                  providerBaseURL.replace(/\/+$/, "") === currentProviderCfg.baseURL
                )
              }
              value={providerApiKey}
              placeholder="sk-..."
              spellCheck={false}
              autoComplete="off"
              className="w-68"
              onChange={(event) => setProviderApiKey(event.target.value)}
            />
          </SettingRow>
        </SettingsGroup>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-sm">
            {providerError ? (
              <p role="alert" className="m-0 text-destructive">
                {providerError}
              </p>
            ) : providerNotice ? (
              <p role="status" className="m-0 text-muted-foreground">
                {providerNotice}
              </p>
            ) : null}
          </div>
          <Button type="submit" disabled={savingProvider || testingFeature !== null}>
            {savingProvider
              ? "保存中…"
              : `保存「${AI_PROVIDER_DEFAULTS[selectedProvider].label}」密钥`}
          </Button>
        </div>
      </form>

      <form className="flex flex-col gap-6" onSubmit={handleSaveAssignments}>
        <fieldset
          disabled={savingAssignments || testingFeature !== null}
          className="flex min-w-0 flex-col gap-6"
        >
          <SettingsGroup title="笔记 AI">
            <SettingRow title="服务商" description="用于笔记改写、润色、总结与文档块编辑。">
              <NativeSelect
                aria-label="笔记 AI 服务商"
                value={settings.notes.provider}
                onChange={(event) => {
                  const nextProvider = event.target.value as AIProviderId;
                  const prevDefault =
                    AI_PROVIDER_DEFAULTS[settings.notes.provider].defaultNotesModel;
                  const nextDefault = AI_PROVIDER_DEFAULTS[nextProvider].defaultNotesModel;
                  const shouldSwapModel =
                    !settings.notes.model.trim() || settings.notes.model === prevDefault;
                  setSettings({
                    ...settings,
                    notes: {
                      provider: nextProvider,
                      model: shouldSwapModel && nextDefault ? nextDefault : settings.notes.model,
                    },
                  });
                }}
              >
                {renderProviderOptions()}
              </NativeSelect>
            </SettingRow>
            <SettingRow title="模型 ID" description="建议使用支持工具调用的模型。">
              <Input
                aria-label="笔记 AI 模型 ID"
                required
                value={settings.notes.model}
                spellCheck={false}
                autoComplete="off"
                className="w-60"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    notes: { ...settings.notes, model: event.target.value },
                  })
                }
              />
            </SettingRow>
            <SettingRow
              title="连接测试"
              description={
                testNotice?.feature === "notes"
                  ? testNotice.message
                  : "发送一条短测试验证流式输出与工具调用。"
              }
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!settings.providers[settings.notes.provider].hasKey || assignmentsDirty}
                onClick={() => void handleTest("notes")}
              >
                {testingFeature === "notes" ? "测试中…" : "测试连接"}
              </Button>
            </SettingRow>
          </SettingsGroup>

          <SettingsGroup title="语音输入">
            <SettingRow
              title="服务商"
              description="实时 WebSocket 识别与原生 ASR 模型需使用阿里云百炼 DashScope。"
            >
              <NativeSelect
                aria-label="语音输入服务商"
                value={settings.voice.provider}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    voice: {
                      ...settings.voice,
                      provider: event.target.value as AIProviderId,
                    },
                  })
                }
              >
                {renderProviderOptions()}
              </NativeSelect>
            </SettingRow>
            <SettingRow
              title="语音识别模型"
              description="如 qwen3-asr-flash 或 qwen3-asr-flash-realtime。"
            >
              <Input
                aria-label="语音识别模型"
                required
                value={settings.voice.asrModel}
                spellCheck={false}
                autoComplete="off"
                className="w-60"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    voice: { ...settings.voice, asrModel: event.target.value },
                  })
                }
              />
            </SettingRow>
            <SettingRow
              title="去掉口水词并理顺表达"
              description="识别后自动理解原意、去掉“嗯/那个/就是”等口水词，保留中英术语。"
            >
              <Switch
                aria-label="去掉口水词并理顺表达"
                checked={settings.voice.polishEnabled}
                onCheckedChange={(checked) =>
                  setSettings({
                    ...settings,
                    voice: { ...settings.voice, polishEnabled: checked },
                  })
                }
              />
            </SettingRow>
            {settings.voice.polishEnabled && (
              <SettingRow
                title="口述整理模型"
                description="默认使用 qwen-flash；支持混合思考模型。"
              >
                <Input
                  aria-label="口述整理模型"
                  required
                  value={settings.voice.polishModel}
                  spellCheck={false}
                  autoComplete="off"
                  className="w-60"
                  onChange={(event) =>
                    setSettings({
                      ...settings,
                      voice: { ...settings.voice, polishModel: event.target.value },
                    })
                  }
                />
              </SettingRow>
            )}
            <SettingRow
              title="连接测试"
              description={
                testNotice?.feature === "voice"
                  ? testNotice.message
                  : "验证当前语音服务商密钥和文本整理模型可用。"
              }
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!settings.providers[settings.voice.provider].hasKey || assignmentsDirty}
                onClick={() => void handleTest("voice")}
              >
                {testingFeature === "voice" ? "测试中…" : "测试连接"}
              </Button>
            </SettingRow>
          </SettingsGroup>

          <SettingsGroup title="截屏翻译">
            <SettingRow
              title="服务商"
              description="macOS 优先本地高精度识图后再翻译，任意快速文本或多模态模型均可用。"
            >
              <NativeSelect
                aria-label="截屏翻译服务商"
                value={settings.screenshotTranslate.provider}
                onChange={(event) => {
                  const nextProvider = event.target.value as AIProviderId;
                  const prevDefault =
                    AI_PROVIDER_DEFAULTS[settings.screenshotTranslate.provider]
                      .defaultTranslateModel;
                  const nextDefault = AI_PROVIDER_DEFAULTS[nextProvider].defaultTranslateModel;
                  const shouldSwapModel =
                    !settings.screenshotTranslate.model.trim() ||
                    settings.screenshotTranslate.model === prevDefault;
                  setSettings({
                    ...settings,
                    screenshotTranslate: {
                      ...settings.screenshotTranslate,
                      provider: nextProvider,
                      model:
                        shouldSwapModel && nextDefault
                          ? nextDefault
                          : settings.screenshotTranslate.model,
                    },
                  });
                }}
              >
                {renderProviderOptions()}
              </NativeSelect>
            </SettingRow>
            <SettingRow
              title="翻译模型 ID"
              description="推荐 qwen-flash、deepseek-chat、gpt-4o-mini 等响应速度快的模型。"
            >
              <Input
                aria-label="截屏翻译模型 ID"
                required
                value={settings.screenshotTranslate.model}
                spellCheck={false}
                autoComplete="off"
                className="w-60"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    screenshotTranslate: {
                      ...settings.screenshotTranslate,
                      model: event.target.value,
                    },
                  })
                }
              />
            </SettingRow>
            <SettingRow title="默认目标语言" description="截屏翻译时默认使用的目标语言。">
              <NativeSelect
                aria-label="默认目标语言"
                value={settings.screenshotTranslate.targetLanguage}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    screenshotTranslate: {
                      ...settings.screenshotTranslate,
                      targetLanguage: event.target.value as ScreenshotTargetLanguage,
                    },
                  })
                }
              >
                {TARGET_LANGUAGES.map((opt) => (
                  <NativeSelectOption key={opt.value} value={opt.value}>
                    {opt.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingRow>
            <SettingRow
              title="连接测试"
              description={
                testNotice?.feature === "screenshotTranslate"
                  ? testNotice.message
                  : "发送一条短句翻译验证截屏翻译可用。"
              }
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={
                  !settings.providers[settings.screenshotTranslate.provider].hasKey ||
                  assignmentsDirty
                }
                onClick={() => void handleTest("screenshotTranslate")}
              >
                {testingFeature === "screenshotTranslate" ? "测试中…" : "测试连接"}
              </Button>
            </SettingRow>
          </SettingsGroup>

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-sm">
              {assignmentError ? (
                <p role="alert" className="m-0 text-destructive">
                  {assignmentError}
                </p>
              ) : testNotice && !testNotice.ok ? (
                <p role="alert" className="m-0 text-destructive">
                  {testNotice.message}
                </p>
              ) : assignmentNotice ? (
                <p role="status" className="m-0 text-muted-foreground">
                  {assignmentNotice}
                </p>
              ) : assignmentsDirty ? (
                <p role="status" className="m-0 text-amber-600 dark:text-amber-400">
                  模型分配有未保存的改动，保存后即可测试连接。
                </p>
              ) : null}
            </div>
            <Button type="submit">{savingAssignments ? "保存中…" : "保存模型分配"}</Button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
