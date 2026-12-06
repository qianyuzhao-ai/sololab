import {
  AI_PROVIDER_DEFAULTS,
  AI_PROVIDER_IDS,
  type AIProviderId,
  type AISettings,
  type AISettingsInput,
  type AITestFeature,
  DASHSCOPE_REGION_URLS,
  type ScreenshotTargetLanguage,
  VOICE_BUILTIN_MODELS,
} from "@sololab/desktop/api";
import { Check, LoaderCircle, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { Input } from "../../components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { isImeKey } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";
import { useSettingsUnsavedGuard } from "./settings-layout.tsx";

const DASHSCOPE_REGIONS = {
  beijing: { label: "阿里云百炼 · 中国北京（默认）", url: DASHSCOPE_REGION_URLS.beijing },
  singapore: { label: "阿里云百炼 · 新加坡", url: DASHSCOPE_REGION_URLS.singapore },
  custom: { label: "自定义地址", url: "" },
} as const;

type DashScopeRegionKey = keyof typeof DASHSCOPE_REGIONS;

type FeatureSaveStatus = "idle" | "saving" | "saved" | "error";

type TestResult = {
  ok: boolean;
  message: string;
  durationMs?: number;
};

function inferDashScopeRegion(baseURL: string): DashScopeRegionKey {
  const normalized = baseURL.trim().replace(/\/+$/, "");
  if (normalized === DASHSCOPE_REGIONS.beijing.url) return "beijing";
  if (normalized === DASHSCOPE_REGIONS.singapore.url) return "singapore";
  return "custom";
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

const TARGET_LANGUAGES: Array<{ value: ScreenshotTargetLanguage; label: string }> = [
  { value: "auto", label: "自动（中英互译 / 外译中）" },
  { value: "zh-CN", label: "简体中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
];

function FeatureSaveIndicator({ status }: { status: FeatureSaveStatus }) {
  if (status === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />
        保存中…
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-destructive">
        <TriangleAlert aria-hidden="true" className="size-3" />
        保存失败
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-green-600 dark:text-green-400">
      <Check aria-hidden="true" className="size-3" />
      已自动保存
    </span>
  );
}

export function AISettingsPage() {
  const [settings, setSettings] = useState<AISettings>();
  const [savedSnapshot, setSavedSnapshot] = useState<AISettings>();
  const [loadError, setLoadError] = useState("");

  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>("dashscope");
  const [providerBaseURL, setProviderBaseURL] = useState<string>(
    AI_PROVIDER_DEFAULTS.dashscope.baseURL,
  );
  const [providerApiKey, setProviderApiKey] = useState("");
  const [dashScopeCustomMode, setDashScopeCustomMode] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);
  const [clearingKey, setClearingKey] = useState(false);
  const [confirmClearKeyOpen, setConfirmClearKeyOpen] = useState(false);
  const [pendingProviderSwitch, setPendingProviderSwitch] = useState<AIProviderId | null>(null);
  const [providerError, setProviderError] = useState("");

  const [featureSaveState, setFeatureSaveState] = useState<
    Record<AITestFeature, FeatureSaveStatus>
  >({
    notes: "idle",
    voice: "idle",
    screenshotTranslate: "idle",
  });

  const [testingFeatures, setTestingFeatures] = useState<Partial<Record<AITestFeature, boolean>>>(
    {},
  );
  const [testResults, setTestResults] = useState<Partial<Record<AITestFeature, TestResult>>>({});

  const providerUrlInputRef = useRef<HTMLInputElement>(null);
  const savedSnapshotRef = useRef<AISettings | undefined>(undefined);
  // 所有写钥匙串/配置文件的操作串行执行，避免并发保存撞上主进程的 #saving 互斥锁。
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());

  const enqueueTask = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = saveChainRef.current.then(task, task);
    saveChainRef.current = run.catch(() => undefined);
    return run;
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void desktop()
      .ai.settings()
      .then(
        (value) => {
          if (!active) return;
          savedSnapshotRef.current = value;
          setSettings(value);
          setSavedSnapshot(value);
          setProviderBaseURL(value.providers.dashscope.baseURL);
          setDashScopeCustomMode(
            inferDashScopeRegion(value.providers.dashscope.baseURL) === "custom",
          );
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

  // 从「截屏 → 前往截屏翻译设置」跳进来时，平滑滚到对应卡片。
  useEffect(() => {
    if (!settings) return;
    if (window.location.hash !== "#screenshot-translate") return;
    const timer = setTimeout(() => {
      document
        .getElementById("screenshot-translate")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
    return () => clearTimeout(timer);
  }, [settings]);

  const applyProviderSelection = useCallback(
    (id: AIProviderId) => {
      setSelectedProvider(id);
      const base = (savedSnapshotRef.current ?? settings)?.providers[id].baseURL;
      if (base !== undefined) {
        setProviderBaseURL(base);
        setDashScopeCustomMode(id === "dashscope" && inferDashScopeRegion(base) === "custom");
      } else {
        setDashScopeCustomMode(false);
      }
      setProviderApiKey("");
      setProviderError("");
    },
    [settings],
  );

  const normalizedInputUrl = normalizeUrl(providerBaseURL);
  const activeProviders = (savedSnapshot ?? settings)?.providers;
  const currentProviderCfg = activeProviders?.[selectedProvider];
  const providerDirty = Boolean(
    currentProviderCfg &&
      (normalizedInputUrl !== currentProviderCfg.baseURL || providerApiKey.trim().length > 0),
  );

  useSettingsUnsavedGuard(
    providerDirty,
    "当前「服务商与密钥」的连接配置尚未保存，确定放弃修改并离开吗？",
  );

  const handleSelectProviderPill = (id: AIProviderId) => {
    if (id === selectedProvider) return;
    if (providerDirty) {
      setPendingProviderSwitch(id);
      return;
    }
    applyProviderSelection(id);
  };

  const handleSaveProvider = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!settings || savingProvider || clearingKey) return;
    setSavingProvider(true);
    setProviderError("");
    try {
      const saved = await enqueueTask(() =>
        desktop().ai.saveSettings({
          provider: {
            id: selectedProvider,
            baseURL: providerBaseURL,
            ...(providerApiKey.trim() ? { apiKey: providerApiKey.trim() } : {}),
          },
        }),
      );
      // 只把最新 providers 状态并入前端，绝不覆盖下方各功能卡片正在编辑中的草稿。
      setSettings((prev) => (prev ? { ...prev, providers: saved.providers } : saved));
      setSavedSnapshot((prev) => {
        const next = prev ? { ...prev, providers: saved.providers } : saved;
        savedSnapshotRef.current = next;
        return next;
      });
      setProviderBaseURL(saved.providers[selectedProvider].baseURL);
      setDashScopeCustomMode(
        selectedProvider === "dashscope" &&
          inferDashScopeRegion(saved.providers[selectedProvider].baseURL) === "custom",
      );
      setProviderApiKey("");
      toast.success(`已保存「${AI_PROVIDER_DEFAULTS[selectedProvider].label}」密钥配置`);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "保存失败，请重试";
      setProviderError(message);
      toast.error(message);
    } finally {
      setSavingProvider(false);
    }
  };

  const handleClearProviderKey = async () => {
    if (!settings || savingProvider || clearingKey) return;
    setClearingKey(true);
    setProviderError("");
    try {
      const saved = await enqueueTask(() => desktop().ai.clearProviderKey(selectedProvider));
      setSettings((prev) => (prev ? { ...prev, providers: saved.providers } : saved));
      setSavedSnapshot((prev) => {
        const next = prev ? { ...prev, providers: saved.providers } : saved;
        savedSnapshotRef.current = next;
        return next;
      });
      setProviderApiKey("");
      setConfirmClearKeyOpen(false);
      toast.success(`已清除「${AI_PROVIDER_DEFAULTS[selectedProvider].label}」的密钥`);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "清除密钥失败";
      setProviderError(message);
      toast.error(message);
    } finally {
      setClearingKey(false);
    }
  };

  const saveFeaturePatch = useCallback(
    async <K extends AITestFeature>(
      feature: K,
      patch: Pick<AISettingsInput, K>,
    ): Promise<AISettings | null> => {
      setFeatureSaveState((prev) => ({ ...prev, [feature]: "saving" }));
      try {
        const saved = await enqueueTask(() => desktop().ai.saveSettings(patch));
        setSavedSnapshot((prev) => {
          const next = prev ? { ...prev, [feature]: saved[feature] } : saved;
          savedSnapshotRef.current = next;
          return next;
        });
        setSettings((prev) => (prev ? { ...prev, [feature]: saved[feature] } : saved));
        setFeatureSaveState((prev) => ({ ...prev, [feature]: "saved" }));
        return saved;
      } catch (reason) {
        setFeatureSaveState((prev) => ({ ...prev, [feature]: "error" }));
        toast.error(reason instanceof Error ? reason.message : "保存模型设置失败");
        return null;
      }
    },
    [enqueueTask],
  );

  const commitNotesModel = useCallback(async () => {
    if (!settings || !savedSnapshotRef.current) return true;
    const trimmed = settings.notes.model.trim();
    const savedNotes = savedSnapshotRef.current.notes;
    if (!trimmed) {
      setSettings((prev) =>
        prev ? { ...prev, notes: { ...prev.notes, model: savedNotes.model } } : prev,
      );
      toast.error("笔记 AI 模型 ID 不能为空");
      return false;
    }
    if (trimmed === savedNotes.model && settings.notes.provider === savedNotes.provider) {
      return true;
    }
    const saved = await saveFeaturePatch("notes", {
      notes: { provider: settings.notes.provider, model: trimmed },
    });
    return Boolean(saved);
  }, [saveFeaturePatch, settings]);

  const commitTranslateModel = useCallback(async () => {
    if (!settings || !savedSnapshotRef.current) return true;
    const trimmed = settings.screenshotTranslate.model.trim();
    const savedTranslate = savedSnapshotRef.current.screenshotTranslate;
    if (!trimmed) {
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              screenshotTranslate: { ...prev.screenshotTranslate, model: savedTranslate.model },
            }
          : prev,
      );
      toast.error("截屏翻译模型 ID 不能为空");
      return false;
    }
    if (
      trimmed === savedTranslate.model &&
      settings.screenshotTranslate.provider === savedTranslate.provider &&
      settings.screenshotTranslate.targetLanguage === savedTranslate.targetLanguage
    ) {
      return true;
    }
    const saved = await saveFeaturePatch("screenshotTranslate", {
      screenshotTranslate: {
        ...settings.screenshotTranslate,
        model: trimmed,
      },
    });
    return Boolean(saved);
  }, [saveFeaturePatch, settings]);

  const handleTest = async (feature: AITestFeature) => {
    if (!settings || testingFeatures[feature]) return;
    if (feature === "notes") {
      const ok = await commitNotesModel();
      if (!ok) return;
    } else if (feature === "screenshotTranslate") {
      const ok = await commitTranslateModel();
      if (!ok) return;
    }

    setTestingFeatures((prev) => ({ ...prev, [feature]: true }));
    const startedAt = performance.now();
    try {
      await desktop().ai.testConnection(feature);
      const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
      const okMessages: Record<AITestFeature, string> = {
        notes: "连接正常，流式输出与工具调用可用",
        voice: "连接正常，语音识别与去水词接口可用",
        screenshotTranslate: "连接正常，截屏翻译返回正常",
      };
      setTestResults((prev) => ({
        ...prev,
        [feature]: { ok: true, message: okMessages[feature], durationMs },
      }));
    } catch (reason) {
      setTestResults((prev) => ({
        ...prev,
        [feature]: {
          ok: false,
          message: reason instanceof Error ? reason.message : "连接测试失败",
        },
      }));
    } finally {
      setTestingFeatures((prev) => ({ ...prev, [feature]: false }));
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

  if (!settings || !savedSnapshot || !currentProviderCfg) {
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

  const isKeySavedForCurrentUrl =
    currentProviderCfg.hasKey && normalizedInputUrl === currentProviderCfg.baseURL;
  const dashScopeRegion: DashScopeRegionKey =
    selectedProvider === "dashscope"
      ? dashScopeCustomMode
        ? "custom"
        : inferDashScopeRegion(providerBaseURL)
      : "custom";

  const renderProviderOptions = () =>
    AI_PROVIDER_IDS.map((id) => {
      const hasKey = savedSnapshot.providers[id].hasKey;
      return (
        <NativeSelectOption key={id} value={id}>
          {`${AI_PROVIDER_DEFAULTS[id].label}${hasKey ? "（已配置）" : "（未配置）"}`}
        </NativeSelectOption>
      );
    });

  const notesHasKey = savedSnapshot.providers[settings.notes.provider].hasKey;
  const voiceHasKey = savedSnapshot.providers.dashscope.hasKey;
  const translateHasKey = savedSnapshot.providers[settings.screenshotTranslate.provider].hasKey;

  const renderTestDescription = (feature: AITestFeature, fallback: string, hasKey: boolean) => {
    const result = testResults[feature];
    if (result) {
      return (
        <span className={result.ok ? "text-green-600 dark:text-green-400" : "text-destructive"}>
          {result.ok
            ? `✓ ${result.message}${result.durationMs ? ` · ${result.durationMs}ms` : ""}`
            : result.message}
        </span>
      );
    }
    if (!hasKey) {
      return "请先在上方为该服务商保存 API Key，再测试连接。";
    }
    return fallback;
  };

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">AI 模型</h1>
        <p className="m-0 text-sm text-muted-foreground">
          统一配置各家服务商密钥，并为「笔记
          AI」「语音输入」「截屏翻译」分别指定模型。下方各功能模块修改后即刻自动保存。
        </p>
      </header>

      <form className="flex flex-col gap-3" onSubmit={handleSaveProvider}>
        <SettingsGroup title="服务商与密钥">
          <div className="flex flex-wrap gap-1.5 py-3">
            {AI_PROVIDER_IDS.map((id) => {
              const active = selectedProvider === id;
              const configured = savedSnapshot.providers[id].hasKey;
              return (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={active ? "default" : "outline"}
                  onClick={() => handleSelectProviderPill(id)}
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
                  setProviderError("");
                  if (nextRegion === "custom") {
                    setDashScopeCustomMode(true);
                    requestAnimationFrame(() => providerUrlInputRef.current?.focus());
                    return;
                  }
                  setDashScopeCustomMode(false);
                  setProviderBaseURL(DASHSCOPE_REGIONS[nextRegion].url);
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
            description="必须使用 HTTPS 地址；修改地址不会清空当前输入中的密钥。"
          >
            <Input
              ref={providerUrlInputRef}
              aria-label="服务商 API 地址"
              type="url"
              required
              value={providerBaseURL}
              spellCheck={false}
              autoComplete="off"
              className="w-68"
              onChange={(event) => {
                const nextUrl = event.target.value;
                setProviderBaseURL(nextUrl);
                if (selectedProvider === "dashscope") {
                  setDashScopeCustomMode(inferDashScopeRegion(nextUrl) === "custom");
                }
                setProviderError("");
              }}
            />
          </SettingRow>

          <SettingRow
            title={
              <span className="inline-flex items-center gap-2">
                <span>API Key</span>
                {isKeySavedForCurrentUrl && (
                  <Badge variant="secondary" className="text-green-600 dark:text-green-400">
                    已存于钥匙串
                  </Badge>
                )}
              </span>
            }
            description={
              isKeySavedForCurrentUrl
                ? "当前地址已保存密钥；留空保持原密钥，或输入新密钥覆盖。"
                : "仅保存在本机 macOS 钥匙串，不回显。"
            }
          >
            <div className="flex items-center gap-2">
              <Input
                aria-label="服务商 API Key"
                type="password"
                required={!isKeySavedForCurrentUrl}
                value={providerApiKey}
                placeholder={isKeySavedForCurrentUrl ? "输入新密钥以替换…" : "sk-..."}
                spellCheck={false}
                autoComplete="off"
                className="w-60"
                onChange={(event) => {
                  setProviderApiKey(event.target.value);
                  setProviderError("");
                }}
              />
              {isKeySavedForCurrentUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={savingProvider || clearingKey}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setConfirmClearKeyOpen(true)}
                >
                  清除密钥
                </Button>
              )}
            </div>
          </SettingRow>
        </SettingsGroup>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-xs text-muted-foreground">
            {providerError ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                {providerError}
              </p>
            ) : (
              <span>密钥仅保存在本机 macOS 钥匙串</span>
            )}
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={savingProvider || clearingKey || !providerDirty}
          >
            {savingProvider ? "保存中…" : providerDirty ? "保存密钥" : "已保存"}
          </Button>
        </div>
      </form>

      <SettingsGroup
        title="笔记 AI"
        action={<FeatureSaveIndicator status={featureSaveState.notes} />}
      >
        <SettingRow title="服务商" description="用于笔记改写、润色、总结与文档块编辑。">
          <NativeSelect
            aria-label="笔记 AI 服务商"
            value={settings.notes.provider}
            onChange={(event) => {
              const nextProvider = event.target.value as AIProviderId;
              const prevDefault = AI_PROVIDER_DEFAULTS[settings.notes.provider].defaultNotesModel;
              const nextDefault = AI_PROVIDER_DEFAULTS[nextProvider].defaultNotesModel;
              const shouldSwapModel =
                !settings.notes.model.trim() || settings.notes.model === prevDefault;
              const nextNotes = {
                provider: nextProvider,
                model: shouldSwapModel && nextDefault ? nextDefault : settings.notes.model.trim(),
              };
              setSettings((prev) => (prev ? { ...prev, notes: nextNotes } : prev));
              setTestResults((prev) => ({ ...prev, notes: undefined }));
              void saveFeaturePatch("notes", { notes: nextNotes });
            }}
          >
            {renderProviderOptions()}
          </NativeSelect>
        </SettingRow>

        <SettingRow title="模型 ID" description="建议使用支持工具调用的模型，失焦或回车自动保存。">
          <Input
            aria-label="笔记 AI 模型 ID"
            required
            value={settings.notes.model}
            spellCheck={false}
            autoComplete="off"
            className="w-60"
            onChange={(event) =>
              setSettings((prev) =>
                prev ? { ...prev, notes: { ...prev.notes, model: event.target.value } } : prev,
              )
            }
            onBlur={() => void commitNotesModel()}
            onKeyDown={(event) => {
              if (isImeKey(event.nativeEvent)) return;
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
        </SettingRow>

        <SettingRow
          title="连接测试"
          description={renderTestDescription(
            "notes",
            "发送一条短测试验证流式输出与工具调用。",
            notesHasKey,
          )}
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!notesHasKey || Boolean(testingFeatures.notes)}
            onClick={() => void handleTest("notes")}
          >
            {testingFeatures.notes ? "测试中…" : "测试连接"}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title="语音输入"
        action={<FeatureSaveIndicator status={featureSaveState.voice} />}
      >
        <SettingRow
          title="内置语音方案"
          description={`固定使用阿里云百炼纯语音识别（${VOICE_BUILTIN_MODELS.asrModel}，只转写不回答）与轻量去水词（${VOICE_BUILTIN_MODELS.polishModel}），共用上方「阿里云百炼」密钥与地域。`}
        >
          <span
            className={`text-xs ${
              voiceHasKey
                ? "text-green-600 dark:text-green-400"
                : "text-amber-600 dark:text-amber-400"
            }`}
          >
            {voiceHasKey ? "已配置百炼密钥" : "需先配置阿里云百炼密钥"}
          </span>
        </SettingRow>

        <SettingRow
          title="去掉口水词并理顺表达"
          description={`开启后由内置轻量模型（${VOICE_BUILTIN_MODELS.polishModel}）清理“嗯/那个/就是”等口水词，保留中英术语。`}
        >
          <Switch
            aria-label="去掉口水词并理顺表达"
            checked={settings.voice.polishEnabled}
            onCheckedChange={(checked) => {
              const nextVoice = { polishEnabled: checked };
              setSettings((prev) => (prev ? { ...prev, voice: nextVoice } : prev));
              void saveFeaturePatch("voice", { voice: nextVoice });
            }}
          />
        </SettingRow>

        <SettingRow
          title="连接测试"
          description={renderTestDescription(
            "voice",
            "验证阿里云百炼密钥、纯语音识别与去水词接口可用。",
            voiceHasKey,
          )}
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!voiceHasKey || Boolean(testingFeatures.voice)}
            onClick={() => void handleTest("voice")}
          >
            {testingFeatures.voice ? "测试中…" : "测试连接"}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        id="screenshot-translate"
        title="截屏翻译"
        action={<FeatureSaveIndicator status={featureSaveState.screenshotTranslate} />}
      >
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
                AI_PROVIDER_DEFAULTS[settings.screenshotTranslate.provider].defaultTranslateModel;
              const nextDefault = AI_PROVIDER_DEFAULTS[nextProvider].defaultTranslateModel;
              const shouldSwapModel =
                !settings.screenshotTranslate.model.trim() ||
                settings.screenshotTranslate.model === prevDefault;
              const nextTranslate = {
                ...settings.screenshotTranslate,
                provider: nextProvider,
                model:
                  shouldSwapModel && nextDefault
                    ? nextDefault
                    : settings.screenshotTranslate.model.trim(),
              };
              setSettings((prev) =>
                prev ? { ...prev, screenshotTranslate: nextTranslate } : prev,
              );
              setTestResults((prev) => ({ ...prev, screenshotTranslate: undefined }));
              void saveFeaturePatch("screenshotTranslate", { screenshotTranslate: nextTranslate });
            }}
          >
            {renderProviderOptions()}
          </NativeSelect>
        </SettingRow>

        <SettingRow
          title="翻译模型 ID"
          description="推荐 qwen-flash、deepseek-chat、gpt-4o-mini 等响应速度快的模型，失焦或回车自动保存。"
        >
          <Input
            aria-label="截屏翻译模型 ID"
            required
            value={settings.screenshotTranslate.model}
            spellCheck={false}
            autoComplete="off"
            className="w-60"
            onChange={(event) =>
              setSettings((prev) =>
                prev
                  ? {
                      ...prev,
                      screenshotTranslate: {
                        ...prev.screenshotTranslate,
                        model: event.target.value,
                      },
                    }
                  : prev,
              )
            }
            onBlur={() => void commitTranslateModel()}
            onKeyDown={(event) => {
              if (isImeKey(event.nativeEvent)) return;
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
        </SettingRow>

        <SettingRow title="默认目标语言" description="截屏翻译时默认使用的目标语言。">
          <NativeSelect
            aria-label="默认目标语言"
            value={settings.screenshotTranslate.targetLanguage}
            onChange={(event) => {
              const nextTranslate = {
                ...settings.screenshotTranslate,
                targetLanguage: event.target.value as ScreenshotTargetLanguage,
              };
              setSettings((prev) =>
                prev ? { ...prev, screenshotTranslate: nextTranslate } : prev,
              );
              void saveFeaturePatch("screenshotTranslate", { screenshotTranslate: nextTranslate });
            }}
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
          description={renderTestDescription(
            "screenshotTranslate",
            "发送一条短句翻译验证截屏翻译可用。",
            translateHasKey,
          )}
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!translateHasKey || Boolean(testingFeatures.screenshotTranslate)}
            onClick={() => void handleTest("screenshotTranslate")}
          >
            {testingFeatures.screenshotTranslate ? "测试中…" : "测试连接"}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <AlertDialog open={confirmClearKeyOpen} onOpenChange={setConfirmClearKeyOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              清除「{AI_PROVIDER_DEFAULTS[selectedProvider].label}」的密钥？
            </AlertDialogTitle>
            <AlertDialogDescription>
              清除后将从本机 macOS 钥匙串移除该服务商当前地址对应的 API
              Key，使用该服务商的功能将暂停直到重新填写。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleClearProviderKey()}>
              确认清除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(pendingProviderSwitch)}
        onOpenChange={(open) => {
          if (!open) setPendingProviderSwitch(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>放弃当前服务商草稿？</AlertDialogTitle>
            <AlertDialogDescription>
              你修改了「{AI_PROVIDER_DEFAULTS[selectedProvider].label}
              」的连接配置但尚未保存，切换服务商将丢弃这些未保存内容。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>继续编辑</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = pendingProviderSwitch;
                setPendingProviderSwitch(null);
                if (target) applyProviderSelection(target);
              }}
            >
              放弃并切换
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
