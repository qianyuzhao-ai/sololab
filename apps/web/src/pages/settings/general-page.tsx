import type { LocalePreference } from "@sololab/desktop/api";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import {
  CONTENT_WIDTH_OPTIONS,
  type ContentWidth,
  type Preferences,
  setPreferences,
  usePreferences,
} from "../../lib/preferences.ts";
import { useAppUpdater } from "../../lib/use-app-updater.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

function ContentWidthToggle({
  ariaLabel,
  value,
  onChange,
}: {
  ariaLabel: string;
  value: ContentWidth;
  onChange: (width: ContentWidth) => void;
}) {
  const { t } = useT();
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-label={ariaLabel}
      value={value}
      onValueChange={(width) => width && onChange(width as ContentWidth)}
    >
      {CONTENT_WIDTH_OPTIONS.map((option) => {
        const label = t(`common.contentWidth.${option.value}.label` as MessageKey);
        const sizeLabel = t(`common.contentWidth.${option.value}.sizeLabel` as MessageKey);
        const description = t(`common.contentWidth.${option.value}.description` as MessageKey);
        return (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            aria-label={t("common.contentWidth.itemAria", { label, sizeLabel })}
            title={`${label} · ${description}`}
            className="px-2.5 text-xs tabular-nums"
          >
            {sizeLabel}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}

export function GeneralPage() {
  const { t } = useT();
  const preferences = usePreferences();
  const { state: updater, checkForUpdates, quitAndInstall } = useAppUpdater();
  const [installing, setInstalling] = useState(false);

  function updateDescription(state: ReturnType<typeof useAppUpdater>["state"]): string {
    switch (state.phase) {
      case "disabled":
        return state.message ?? t("settings.general.update.disabled");
      case "checking":
        return t("settings.general.update.checking");
      case "available":
        return t("settings.general.update.available", {
          version: state.availableVersion ?? t("common.unknown"),
        });
      case "downloading":
        return t("settings.general.update.downloading", {
          version: state.availableVersion ?? t("settings.general.update.newVersionFallback"),
          progress: state.progress ?? 0,
        });
      case "downloaded":
        return t("settings.general.update.downloaded", {
          version: state.availableVersion ?? t("common.unknown"),
        });
      case "not-available":
        return t("settings.general.update.latest");
      case "error":
        return state.message
          ? t("settings.general.update.errorWithMessage", { message: state.message })
          : t("settings.general.update.error");
      default:
        return t("settings.general.update.idle");
    }
  }

  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
    } catch {
      toast.error(t("common.error.savePreferences"));
    }
  }

  async function handleUpdateAction() {
    try {
      if (updater.phase === "downloaded") {
        setInstalling(true);
        await quitAndInstall();
      } else {
        await checkForUpdates();
      }
    } catch (err) {
      setInstalling(false);
      toast.error(err instanceof Error ? err.message : t("common.error.operationFailed"));
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">{t("settings.general.title")}</h1>
        <p className="m-0 text-sm text-muted-foreground">{t("settings.general.subtitle")}</p>
      </header>

      <SettingsGroup title={t("settings.general.group.appearance")}>
        <SettingRow
          title={t("settings.general.theme.title")}
          description={t("settings.general.theme.description")}
        >
          {/* 图标 + 文字三选一分段控件，一眼能看懂，同时保持方向键切换。 */}
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label={t("settings.general.theme.title")}
            value={preferences.theme}
            onValueChange={(theme) => theme && change({ theme: theme as Preferences["theme"] })}
          >
            {(
              [
                ["system", t("settings.general.theme.system")],
                ["light", t("settings.general.theme.light")],
                ["dark", t("settings.general.theme.dark")],
              ] as const
            ).map(([theme, label]) => (
              <ToggleGroupItem
                key={theme}
                value={theme}
                aria-label={label}
                className="gap-1.5 px-2.5 text-xs"
              >
                <span
                  aria-hidden="true"
                  className={`size-3.5 shrink-0 bg-current [mask-size:contain] [mask-position:center] [mask-repeat:no-repeat] ${theme === "system" ? "[mask-image:url(/icons/theme-system.svg)]" : theme === "light" ? "[mask-image:url(/icons/theme-light.svg)]" : "[mask-image:url(/icons/theme-dark.svg)]"}`}
                />
                <span>{label}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>

        <SettingRow
          title={t("settings.general.codingWidth.title")}
          description={t("settings.general.codingWidth.description")}
        >
          <ContentWidthToggle
            ariaLabel={t("settings.general.codingWidth.title")}
            value={preferences.codingContentWidth}
            onChange={(codingContentWidth) => change({ codingContentWidth })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.general.notesWidth.title")}
          description={t("settings.general.notesWidth.description")}
        >
          <ContentWidthToggle
            ariaLabel={t("settings.general.notesWidth.title")}
            value={preferences.notesContentWidth}
            onChange={(notesContentWidth) => change({ notesContentWidth })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.general.language.title")}
          description={t("settings.general.language.description")}
        >
          {/* 语言本身保持原生自称（简体中文 / English），防止误切到陌生语言后找不到切回入口。 */}
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label={t("settings.general.language.title")}
            value={preferences.locale}
            onValueChange={(nextLocale) =>
              nextLocale && change({ locale: nextLocale as LocalePreference })
            }
          >
            {(
              [
                ["system", t("settings.general.language.system")],
                ["zh-CN", t("settings.general.language.zhCN")],
                ["en", t("settings.general.language.en")],
              ] as const
            ).map(([value, label]) => (
              <ToggleGroupItem
                key={value}
                value={value}
                aria-label={label}
                className="px-2.5 text-xs"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.general.group.coding")}>
        <SettingRow
          title={t("settings.general.codingShortcuts.title")}
          description={t("settings.general.codingShortcuts.description")}
        >
          <Button type="button" size="sm" variant="outline" asChild>
            <Link to="/settings/coding/general" replace>
              {t("settings.general.codingShortcuts.action")}
            </Link>
          </Button>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.general.group.about")}>
        <SettingRow
          title={`SoloLab v${updater.currentVersion}`}
          description={updateDescription(updater)}
        >
          {updater.phase === "downloaded" ? (
            <Button
              type="button"
              size="sm"
              disabled={installing}
              onClick={() => void handleUpdateAction()}
            >
              {installing
                ? t("settings.general.update.btnRestarting")
                : t("settings.general.update.btnRestart")}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                updater.phase === "disabled" ||
                updater.phase === "checking" ||
                updater.phase === "downloading"
              }
              onClick={() => void handleUpdateAction()}
            >
              {updater.phase === "checking"
                ? t("settings.general.update.btnChecking")
                : updater.phase === "downloading"
                  ? t("settings.general.update.btnDownloading", { progress: updater.progress ?? 0 })
                  : updater.phase === "disabled"
                    ? t("settings.general.update.btnUnavailable")
                    : t("settings.general.update.btnCheck")}
            </Button>
          )}
        </SettingRow>
      </SettingsGroup>
    </div>
  );
}
