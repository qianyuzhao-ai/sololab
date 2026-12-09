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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { isImeKey } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";
import { useSettingsUnsavedGuard } from "./settings-layout.tsx";

const DASHSCOPE_REGION_OPTIONS = {
  beijing: { labelKey: "settings.ai.region.beijing" as const, url: DASHSCOPE_REGION_URLS.beijing },
  singapore: {
    labelKey: "settings.ai.region.singapore" as const,
    url: DASHSCOPE_REGION_URLS.singapore,
  },
  custom: { labelKey: "settings.ai.region.custom" as const, url: "" },
} as const;

type DashScopeRegionKey = keyof typeof DASHSCOPE_REGION_OPTIONS;

type FeatureSaveStatus = "idle" | "saving" | "saved" | "error";

type TestResult = {
  ok: boolean;
  message: string;
  durationMs?: number;
};

function inferDashScopeRegion(baseURL: string): DashScopeRegionKey {
  const normalized = baseURL.trim().replace(/\/+$/, "");
  if (normalized === DASHSCOPE_REGION_OPTIONS.beijing.url) return "beijing";
  if (normalized === DASHSCOPE_REGION_OPTIONS.singapore.url) return "singapore";
  return "custom";
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function FeatureSaveIndicator({ status }: { status: FeatureSaveStatus }) {
  const { t } = useT();
  if (status === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />
        {t("settings.ai.autoSave.saving")}
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-destructive">
        <TriangleAlert aria-hidden="true" className="size-3" />
        {t("settings.ai.autoSave.error")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-green-600 dark:text-green-400">
      <Check aria-hidden="true" className="size-3" />
      {t("settings.ai.autoSave.saved")}
    </span>
  );
}

export function AISettingsPage() {
  const { t } = useT();
  const providerLabel = useCallback(
    (id: AIProviderId) => t(`settings.aiProvider.${id}` as MessageKey),
    [t],
  );
  const targetLanguages: Array<{ value: ScreenshotTargetLanguage; label: string }> = [
    { value: "auto", label: t("settings.ai.targetLang.auto") },
    { value: "zh-CN", label: "简体中文" },
    { value: "en", label: "English" },
    { value: "ja", label: "日本語" },
    { value: "ko", label: "한국어" },
  ];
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
            setLoadError(t("settings.ai.loadError"));
          }
        },
      );
    return () => {
      active = false;
    };
  }, [t]);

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

  useSettingsUnsavedGuard(providerDirty, t("settings.ai.unsavedGuard"));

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
      toast.success(
        t("settings.ai.provider.savedToast", { name: providerLabel(selectedProvider) }),
      );
    } catch (reason) {
      const message =
        reason instanceof Error ? reason.message : t("settings.ai.provider.saveFailed");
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
      toast.success(
        t("settings.ai.provider.clearedToast", { name: providerLabel(selectedProvider) }),
      );
    } catch (reason) {
      const message =
        reason instanceof Error ? reason.message : t("settings.ai.provider.clearFailed");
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
        toast.error(reason instanceof Error ? reason.message : t("settings.ai.feature.saveFailed"));
        return null;
      }
    },
    [enqueueTask, t],
  );

  const commitNotesModel = useCallback(async () => {
    if (!settings || !savedSnapshotRef.current) return true;
    const trimmed = settings.notes.model.trim();
    const savedNotes = savedSnapshotRef.current.notes;
    if (!trimmed) {
      setSettings((prev) =>
        prev ? { ...prev, notes: { ...prev.notes, model: savedNotes.model } } : prev,
      );
      toast.error(t("settings.ai.notes.modelEmpty"));
      return false;
    }
    if (trimmed === savedNotes.model && settings.notes.provider === savedNotes.provider) {
      return true;
    }
    const saved = await saveFeaturePatch("notes", {
      notes: { provider: settings.notes.provider, model: trimmed },
    });
    return Boolean(saved);
  }, [saveFeaturePatch, settings, t]);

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
      toast.error(t("settings.ai.translate.modelEmpty"));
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
  }, [saveFeaturePatch, settings, t]);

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
        notes: t("settings.ai.test.okNotes"),
        voice: t("settings.ai.test.okVoice"),
        screenshotTranslate: t("settings.ai.test.okTranslate"),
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
          message: reason instanceof Error ? reason.message : t("settings.ai.test.failed"),
        },
      }));
    } finally {
      setTestingFeatures((prev) => ({ ...prev, [feature]: false }));
    }
  };

  if (!isDesktop) {
    return (
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.ai.title")}</h1>
          <p className="m-0 text-[13px] text-muted-foreground">
            {t("settings.ai.desktopOnlySubtitle")}
          </p>
        </header>
        <p className="m-0 text-sm text-muted-foreground">{t("settings.ai.desktopOnlyHint")}</p>
      </div>
    );
  }

  if (!settings || !savedSnapshot || !currentProviderCfg) {
    return (
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.ai.title")}</h1>
        </header>
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {loadError || t("settings.ai.loading")}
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
        <SelectItem key={id} value={id} className="text-xs">
          {`${providerLabel(id)}${hasKey ? t("settings.ai.provider.configuredSuffix") : t("settings.ai.provider.unconfiguredSuffix")}`}
        </SelectItem>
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
      return t("settings.ai.test.needKey");
    }
    return fallback;
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.ai.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.ai.subtitle")}</p>
      </header>

      <form className="flex flex-col gap-3" onSubmit={handleSaveProvider}>
        <SettingsGroup title={t("settings.ai.group.providers")}>
          <div className="flex flex-wrap gap-1.5 px-4 py-3">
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
                  {providerLabel(id)}
                </Button>
              );
            })}
          </div>

          {selectedProvider === "dashscope" && (
            <SettingRow
              title={t("settings.ai.region.title")}
              description={t("settings.ai.region.description")}
            >
              <Select
                value={dashScopeRegion}
                onValueChange={(value) => {
                  const nextRegion = value as DashScopeRegionKey;
                  setProviderError("");
                  if (nextRegion === "custom") {
                    setDashScopeCustomMode(true);
                    requestAnimationFrame(() => providerUrlInputRef.current?.focus());
                    return;
                  }
                  setDashScopeCustomMode(false);
                  setProviderBaseURL(DASHSCOPE_REGION_OPTIONS[nextRegion].url);
                }}
              >
                <SelectTrigger
                  aria-label={t("settings.ai.region.title")}
                  className="h-8 min-w-44 bg-background text-xs font-medium dark:bg-card"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="end">
                  {Object.entries(DASHSCOPE_REGION_OPTIONS).map(([key, item]) => (
                    <SelectItem key={key} value={key} className="text-xs">
                      {t(item.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
          )}

          <SettingRow
            title={t("settings.ai.baseUrl.title")}
            description={t("settings.ai.baseUrl.description")}
          >
            <Input
              ref={providerUrlInputRef}
              aria-label={t("settings.ai.baseUrl.aria")}
              type="url"
              required
              value={providerBaseURL}
              spellCheck={false}
              autoComplete="off"
              className="h-8 w-68 bg-background text-xs dark:bg-background"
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
                    {t("settings.ai.apiKey.savedBadge")}
                  </Badge>
                )}
              </span>
            }
            description={
              isKeySavedForCurrentUrl
                ? t("settings.ai.apiKey.savedDesc")
                : t("settings.ai.apiKey.unsavedDesc")
            }
          >
            <div className="flex items-center gap-2">
              <Input
                aria-label={t("settings.ai.apiKey.aria")}
                type="password"
                required={!isKeySavedForCurrentUrl}
                value={providerApiKey}
                placeholder={
                  isKeySavedForCurrentUrl ? t("settings.ai.apiKey.replacePlaceholder") : "sk-..."
                }
                spellCheck={false}
                autoComplete="off"
                className="h-8 w-60 bg-background font-mono text-xs dark:bg-background"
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
                  {t("settings.ai.apiKey.clear")}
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
              <span>{t("settings.ai.apiKey.keychainHint")}</span>
            )}
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={savingProvider || clearingKey || !providerDirty}
          >
            {savingProvider
              ? t("common.saving")
              : providerDirty
                ? t("settings.ai.apiKey.save")
                : t("settings.ai.apiKey.saved")}
          </Button>
        </div>
      </form>

      <SettingsGroup
        title={t("settings.ai.group.notes")}
        action={<FeatureSaveIndicator status={featureSaveState.notes} />}
      >
        <SettingRow
          title={t("settings.ai.provider.label")}
          description={t("settings.ai.notes.providerDesc")}
        >
          <Select
            value={settings.notes.provider}
            onValueChange={(value) => {
              const nextProvider = value as AIProviderId;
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
            <SelectTrigger
              aria-label={t("settings.ai.notes.providerAria")}
              className="h-8 min-w-44 bg-background text-xs font-medium dark:bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {renderProviderOptions()}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          title={t("settings.ai.notes.modelTitle")}
          description={t("settings.ai.notes.modelDesc")}
        >
          <Input
            aria-label={t("settings.ai.notes.modelAria")}
            required
            value={settings.notes.model}
            spellCheck={false}
            autoComplete="off"
            className="h-8 w-60 bg-background font-mono text-xs dark:bg-background"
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
          title={t("settings.ai.test.title")}
          description={renderTestDescription(
            "notes",
            t("settings.ai.notes.testFallback"),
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
            {testingFeatures.notes ? t("settings.ai.test.testing") : t("settings.ai.test.action")}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        title={t("settings.ai.group.voice")}
        action={<FeatureSaveIndicator status={featureSaveState.voice} />}
      >
        <SettingRow
          title={t("settings.ai.voice.builtinTitle")}
          description={t("settings.ai.voice.builtinDesc", {
            asrModel: VOICE_BUILTIN_MODELS.asrModel,
            polishModel: VOICE_BUILTIN_MODELS.polishModel,
          })}
        >
          <span
            className={`text-xs ${
              voiceHasKey
                ? "text-green-600 dark:text-green-400"
                : "text-amber-600 dark:text-amber-400"
            }`}
          >
            {voiceHasKey ? t("settings.ai.voice.keyConfigured") : t("settings.ai.voice.keyMissing")}
          </span>
        </SettingRow>

        <SettingRow
          title={t("settings.ai.voice.polishTitle")}
          description={t("settings.ai.voice.polishDesc", {
            polishModel: VOICE_BUILTIN_MODELS.polishModel,
          })}
        >
          <Switch
            aria-label={t("settings.ai.voice.polishTitle")}
            checked={settings.voice.polishEnabled}
            onCheckedChange={(checked) => {
              const nextVoice = { polishEnabled: checked };
              setSettings((prev) => (prev ? { ...prev, voice: nextVoice } : prev));
              void saveFeaturePatch("voice", { voice: nextVoice });
            }}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.ai.test.title")}
          description={renderTestDescription(
            "voice",
            t("settings.ai.voice.testFallback"),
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
            {testingFeatures.voice ? t("settings.ai.test.testing") : t("settings.ai.test.action")}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup
        id="screenshot-translate"
        title={t("settings.ai.group.translate")}
        action={<FeatureSaveIndicator status={featureSaveState.screenshotTranslate} />}
      >
        <SettingRow
          title={t("settings.ai.provider.label")}
          description={t("settings.ai.translate.providerDesc")}
        >
          <Select
            value={settings.screenshotTranslate.provider}
            onValueChange={(value) => {
              const nextProvider = value as AIProviderId;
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
            <SelectTrigger
              aria-label={t("settings.ai.translate.providerAria")}
              className="h-8 min-w-44 bg-background text-xs font-medium dark:bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {renderProviderOptions()}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          title={t("settings.ai.translate.modelTitle")}
          description={t("settings.ai.translate.modelDesc")}
        >
          <Input
            aria-label={t("settings.ai.translate.modelAria")}
            required
            value={settings.screenshotTranslate.model}
            spellCheck={false}
            autoComplete="off"
            className="h-8 w-60 bg-background font-mono text-xs dark:bg-background"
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

        <SettingRow
          title={t("settings.ai.translate.targetLangTitle")}
          description={t("settings.ai.translate.targetLangDesc")}
        >
          <Select
            value={settings.screenshotTranslate.targetLanguage}
            onValueChange={(value) => {
              const nextTranslate = {
                ...settings.screenshotTranslate,
                targetLanguage: value as ScreenshotTargetLanguage,
              };
              setSettings((prev) =>
                prev ? { ...prev, screenshotTranslate: nextTranslate } : prev,
              );
              void saveFeaturePatch("screenshotTranslate", { screenshotTranslate: nextTranslate });
            }}
          >
            <SelectTrigger
              aria-label={t("settings.ai.translate.targetLangTitle")}
              className="h-8 min-w-36 bg-background text-xs font-medium dark:bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {targetLanguages.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          title={t("settings.ai.test.title")}
          description={renderTestDescription(
            "screenshotTranslate",
            t("settings.ai.translate.testFallback"),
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
            {testingFeatures.screenshotTranslate
              ? t("settings.ai.test.testing")
              : t("settings.ai.test.action")}
          </Button>
        </SettingRow>
      </SettingsGroup>

      <AlertDialog open={confirmClearKeyOpen} onOpenChange={setConfirmClearKeyOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("settings.ai.clearDialog.title", { name: providerLabel(selectedProvider) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.ai.clearDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleClearProviderKey()}>
              {t("settings.ai.clearDialog.confirm")}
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
            <AlertDialogTitle>{t("settings.ai.switchDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.ai.switchDialog.description", {
                name: providerLabel(selectedProvider),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("settings.layout.unsaved.keepEditing")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = pendingProviderSwitch;
                setPendingProviderSwitch(null);
                if (target) applyProviderSelection(target);
              }}
            >
              {t("settings.ai.switchDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
