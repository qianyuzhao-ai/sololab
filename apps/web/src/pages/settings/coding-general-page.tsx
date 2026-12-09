import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { useBrowserPrefs, VIEWPORTS, type Viewport } from "../../lib/coding/browser-prefs.ts";
import {
  TERMINAL_CURSOR_STYLE_LABEL_KEYS,
  TERMINAL_CURSOR_STYLE_OPTIONS,
  TERMINAL_SCROLLBACK_OPTIONS,
  type TerminalCursorStyle,
  useTerminalSettings,
} from "../../lib/coding/terminal-prefs.ts";
import { formatLocaleNumber, useT } from "../../lib/i18n/index.ts";
import { type Preferences, setPreferences, usePreferences } from "../../lib/preferences.ts";
import { SettingRow, SettingsGroup } from "./settings-group.tsx";

export function CodingGeneralPage() {
  const { t } = useT();
  const preferences = usePreferences();
  const [browserPrefs, setBrowserPrefs] = useBrowserPrefs();
  const [terminalSettings, setTerminalSettings] = useTerminalSettings();

  function change(value: Partial<Preferences>) {
    try {
      setPreferences(value);
    } catch {
      toast.error(t("common.error.savePreferences"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold tracking-tight">
          {t("settings.codingGeneral.title")}
        </h1>
        <p className="m-0 text-[13px] text-muted-foreground">
          {t("settings.codingGeneral.subtitle")}
        </p>
      </header>

      <SettingsGroup title={t("settings.codingGeneral.group.sessionInput")}>
        <SettingRow
          title={t("settings.codingGeneral.restore.title")}
          description={t("settings.codingGeneral.restore.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.restore.title")}
            checked={preferences.codingRestoreLastSession}
            onCheckedChange={(checked) => change({ codingRestoreLastSession: checked })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.permission.title")}
          description={t("settings.codingGeneral.permission.description")}
        >
          <Select
            value={preferences.codingDefaultPermission}
            onValueChange={(next) =>
              next &&
              change({
                codingDefaultPermission: next as Preferences["codingDefaultPermission"],
              })
            }
          >
            <SelectTrigger
              size="sm"
              aria-label={t("settings.codingGeneral.permission.title")}
              className="w-48 bg-background text-xs font-medium dark:bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectItem value="agent" className="text-xs">
                {t("settings.codingGeneral.permission.agent")}
              </SelectItem>
              <SelectItem value="default" className="text-xs">
                {t("settings.codingGeneral.permission.default")}
              </SelectItem>
              <SelectItem value="accept-edits" className="text-xs">
                {t("settings.codingGeneral.permission.acceptEdits")}
              </SelectItem>
              <SelectItem value="auto" className="text-xs">
                {t("settings.codingGeneral.permission.auto")}
              </SelectItem>
              <SelectItem value="plan" className="text-xs">
                {t("settings.codingGeneral.permission.plan")}
              </SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.followUp.title")}
          description={
            preferences.codingFollowUp === "queue"
              ? t("settings.codingGeneral.followUp.descQueue")
              : t("settings.codingGeneral.followUp.descSteer")
          }
        >
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label={t("settings.codingGeneral.followUp.title")}
            value={preferences.codingFollowUp}
            onValueChange={(next) =>
              next && change({ codingFollowUp: next as Preferences["codingFollowUp"] })
            }
          >
            <ToggleGroupItem value="queue" className="h-7 px-3 text-xs">
              {t("settings.codingGeneral.followUp.queueShort")}
            </ToggleGroupItem>
            <ToggleGroupItem value="steer" className="h-7 px-3 text-xs">
              {t("settings.codingGeneral.followUp.steerShort")}
            </ToggleGroupItem>
          </ToggleGroup>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.codingGeneral.group.browser")}>
        <SettingRow
          title={t("settings.codingGeneral.browser.openLinks.title")}
          description={t("settings.codingGeneral.browser.openLinks.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.browser.openLinks.title")}
            checked={browserPrefs.openLinksInBrowser}
            onCheckedChange={(checked) => setBrowserPrefs({ openLinksInBrowser: checked })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.browser.viewport.title")}
          description={t("settings.codingGeneral.browser.viewport.description")}
        >
          <Select
            value={browserPrefs.viewport}
            onValueChange={(next) => next && setBrowserPrefs({ viewport: next as Viewport })}
          >
            <SelectTrigger
              size="sm"
              aria-label={t("settings.codingGeneral.browser.viewport.title")}
              className="w-40 bg-background text-xs font-medium dark:bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {VIEWPORTS.map((vp) => (
                <SelectItem key={vp.value} value={vp.value} className="text-xs">
                  {vp.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("settings.codingGeneral.group.terminal")}>
        <SettingRow
          title={t("settings.codingGeneral.terminal.cursorStyle.title")}
          description={t("settings.codingGeneral.terminal.cursorStyle.description")}
        >
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label={t("settings.codingGeneral.terminal.cursorStyle.title")}
            value={terminalSettings.cursorStyle}
            onValueChange={(next) =>
              next && setTerminalSettings({ cursorStyle: next as TerminalCursorStyle })
            }
          >
            {TERMINAL_CURSOR_STYLE_OPTIONS.map((style) => (
              <ToggleGroupItem key={style} value={style} className="h-7 px-2.5 text-xs">
                {t(TERMINAL_CURSOR_STYLE_LABEL_KEYS[style])}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.terminal.cursorBlink.title")}
          description={t("settings.codingGeneral.terminal.cursorBlink.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.terminal.cursorBlink.title")}
            checked={terminalSettings.cursorBlink}
            onCheckedChange={(checked) => setTerminalSettings({ cursorBlink: checked })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.terminal.copyOnSelect.title")}
          description={t("settings.codingGeneral.terminal.copyOnSelect.description")}
        >
          <Switch
            aria-label={t("settings.codingGeneral.terminal.copyOnSelect.title")}
            checked={terminalSettings.copyOnSelect}
            onCheckedChange={(checked) => setTerminalSettings({ copyOnSelect: checked })}
          />
        </SettingRow>

        <SettingRow
          title={t("settings.codingGeneral.terminal.scrollback.title")}
          description={t("settings.codingGeneral.terminal.scrollback.description")}
        >
          <Select
            value={String(terminalSettings.scrollback)}
            onValueChange={(next) => next && setTerminalSettings({ scrollback: Number(next) })}
          >
            <SelectTrigger
              size="sm"
              aria-label={t("settings.codingGeneral.terminal.scrollback.title")}
              className="w-36 bg-background text-xs font-medium dark:bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {TERMINAL_SCROLLBACK_OPTIONS.map((lines) => (
                <SelectItem key={lines} value={String(lines)} className="text-xs tabular-nums">
                  {t("settings.codingGeneral.terminal.scrollbackLines", {
                    count: formatLocaleNumber(lines),
                  })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </SettingsGroup>
    </div>
  );
}
