import type { LocalePreference } from "@sololab/desktop/api";
import { Bell } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { openDesktopNotificationSettings, showDesktopNotification } from "../../lib/desktop.ts";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import {
  CODING_FONT_SIZE_OPTIONS,
  CONTENT_WIDTH_OPTIONS,
  type CodingFontSize,
  type ContentWidth,
  getCodingFontSizeOption,
  type MenuStyle,
  type Preferences,
  type ScrollbarVisibility,
  setPreferences,
  usePreferences,
} from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

/** 语义化的宽度下拉选择：只展示「标准 / 宽屏 / 超宽 / 全宽」，不暴露具体像素数字。 */
function ContentWidthSelect({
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
    <Select value={value} onValueChange={(next) => next && onChange(next as ContentWidth)}>
      <SelectTrigger
        size="sm"
        aria-label={ariaLabel}
        className="w-36 bg-background text-xs font-medium dark:bg-background"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {CONTENT_WIDTH_OPTIONS.map((option) => {
          const label = t(`common.contentWidth.${option.value}.label` as MessageKey);
          return (
            <SelectItem key={option.value} value={option.value} className="text-xs">
              {label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

export function GeneralPage() {
  const { t, locale } = useT();
  const isEn = locale === "en";
  const preferences = usePreferences();
  const [testingNotification, setTestingNotification] = useState(false);
  const [testSent, setTestSent] = useState(false);

  const fontSizeOption = getCodingFontSizeOption(preferences.codingFontSize);
  const currentFontSizeLabel = t(
    `settings.general.codingFontSize.${preferences.codingFontSize}` as MessageKey,
  );

  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
    } catch {
      toast.error(t("common.error.savePreferences"));
    }
  }

  async function handleTestNotification() {
    setTestingNotification(true);
    try {
      const result = await showDesktopNotification({
        kind: "test",
        tag: "test-notification",
        title: t("settings.codingGeneral.test.notificationTitle"),
        body: t("settings.codingGeneral.test.notificationBody"),
        silent: !preferences.codingDesktopNotificationSound,
        force: true,
      });
      if (!result.shown && result.reason === "unsupported") {
        toast.error(t("settings.codingGeneral.test.unsupported"));
        return;
      }
      setTestSent(true);
      toast.success(t("settings.codingGeneral.test.sentToast"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("settings.codingGeneral.test.sendFailed"));
    } finally {
      setTestingNotification(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">{t("settings.general.title")}</h1>
        <p className="m-0 text-[13px] text-muted-foreground">{t("settings.general.subtitle")}</p>
      </header>

      <SettingsGroup title={t("settings.general.group.interface")}>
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
                className="h-7 gap-1.5 px-2.5 text-xs"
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
                className="h-7 px-2.5 text-xs"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>

        <SettingRow
          title={t("settings.general.scrollbar.title")}
          description={t("settings.general.scrollbar.description")}
        >
          <Select
            value={preferences.scrollbarVisibility}
            onValueChange={(next) =>
              next && change({ scrollbarVisibility: next as ScrollbarVisibility })
            }
          >
            <SelectTrigger
              size="sm"
              aria-label={t("settings.general.scrollbar.title")}
              className="w-36 bg-background text-xs font-medium dark:bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {(
                [
                  ["system", t("settings.general.scrollbar.system")],
                  ["hidden", t("settings.general.scrollbar.hidden")],
                ] as const
              ).map(([value, label]) => (
                <SelectItem key={value} value={value} className="text-xs">
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          title={isEn ? "Menu style" : "菜单样式"}
          description={
            isEn
              ? "Choose macOS native style or SoloLab style for context and action menus."
              : "右键菜单与操作下拉菜单的样式；跟随系统在 Mac 客户端中将使用原生系统菜单。"
          }
        >
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label={isEn ? "Menu style" : "菜单样式"}
            value={preferences.menuStyle}
            onValueChange={(nextStyle) =>
              nextStyle && change({ menuStyle: nextStyle as MenuStyle })
            }
          >
            {(
              [
                ["system", isEn ? "Follow system" : "跟随系统"],
                ["sololab", "SoloLab"],
              ] as const
            ).map(([value, label]) => (
              <ToggleGroupItem
                key={value}
                value={value}
                aria-label={label}
                className="h-7 px-2.5 text-xs"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.general.group.typographyLayout")}>
        <div className="flex flex-col">
          <SettingRow
            title={t("settings.general.codingFontSize.title")}
            description={t("settings.general.codingFontSize.description")}
          >
            <Select
              value={preferences.codingFontSize}
              onValueChange={(next) => next && change({ codingFontSize: next as CodingFontSize })}
            >
              <SelectTrigger
                size="sm"
                aria-label={t("settings.general.codingFontSize.title")}
                className="w-36 bg-background text-xs font-medium dark:bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {CODING_FONT_SIZE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value} className="text-xs">
                    {t(`settings.general.codingFontSize.${option.value}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>

          {/* 紧贴字号选项下方的轻预览条，切换档位时可以立刻感受到正文和行内代码比例变化。 */}
          <div className="px-4 pb-3.5">
            <div className="flex flex-col gap-1.5 rounded-lg border border-border/65 bg-background px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
                <span className="tracking-wider uppercase">
                  {t("settings.general.codingFontSize.previewLabel")}
                </span>
                <span>{currentFontSizeLabel}</span>
              </div>
              <p
                className="m-0 leading-relaxed text-foreground transition-[font-size] duration-150"
                style={{ fontSize: `${fontSizeOption.px}px` }}
              >
                {t("settings.general.codingFontSize.previewSample")}
              </p>
            </div>
          </div>
        </div>

        <SettingRow
          title={t("settings.general.codingWidth.title")}
          description={t("settings.general.codingWidth.description")}
        >
          <ContentWidthSelect
            ariaLabel={t("settings.general.codingWidth.title")}
            value={preferences.codingContentWidth}
            onChange={(codingContentWidth) => change({ codingContentWidth })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.general.notesWidth.title")}
          description={t("settings.general.notesWidth.description")}
        >
          <ContentWidthSelect
            ariaLabel={t("settings.general.notesWidth.title")}
            value={preferences.notesContentWidth}
            onChange={(notesContentWidth) => change({ notesContentWidth })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.codingGeneral.group.notifications")}>
        <SettingRow
          title={t("settings.codingGeneral.notify.title")}
          description={t("settings.codingGeneral.notify.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.notify.title")}
            checked={preferences.codingDesktopNotifications}
            onCheckedChange={(checked) => {
              setTestSent(false);
              change({ codingDesktopNotifications: checked });
            }}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.sound.title")}
          description={t("settings.codingGeneral.sound.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.sound.title")}
            disabled={!preferences.codingDesktopNotifications}
            checked={preferences.codingDesktopNotificationSound}
            onCheckedChange={(checked) => change({ codingDesktopNotificationSound: checked })}
          />
        </SettingRow>

        {isDesktop && (
          <SettingRow
            title={t("settings.codingGeneral.test.title")}
            description={
              <span className="flex flex-col gap-1">
                <span>{t("settings.codingGeneral.test.description")}</span>
                {testSent && (
                  <span className="text-xs text-green-600 dark:text-green-400">
                    {t("settings.codingGeneral.test.sentHint")}
                  </span>
                )}
              </span>
            }
          >
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!preferences.codingDesktopNotifications || testingNotification}
                onClick={() => void handleTestNotification()}
              >
                <Bell aria-hidden="true" className="size-3.5" />
                {testingNotification
                  ? t("settings.codingGeneral.test.sending")
                  : t("settings.codingGeneral.test.send")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  void openDesktopNotificationSettings().catch((err) =>
                    toast.error(
                      err instanceof Error
                        ? err.message
                        : t("settings.codingGeneral.test.openSettingsFailed"),
                    ),
                  )
                }
              >
                {t("settings.codingGeneral.test.openSystemSettings")}
              </Button>
            </div>
          </SettingRow>
        )}
      </SettingsGroup>
    </div>
  );
}
